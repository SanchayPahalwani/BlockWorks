import { BrowserWindow, ipcMain, dialog } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { dirname, isAbsolute, resolve as resolvePath } from 'node:path'
import { Engine } from '@blockwork/data-engine'
import {
  createRegistry,
  createFrameStore,
  createScheduler,
  createExecutor,
  createSchemaGraph,
  wrapWithPolarsDispatch,
} from '@blockwork/runtime'
import type {
  EngineAPI,
  Workflow,
  BlockDefinition,
  BlockManifest,
  FrameSchema,
} from '@blockwork/sdk'
import { defineBlock, arg, input, port } from '@blockwork/sdk'

/**
 * Minimal shape of the Anthropic `/v1/messages` response we consume. We only
 * read `content[0].text`; the API returns far more, but pinning the shape
 * keeps the JSON.parse boundary honest.
 */
interface AnthropicMessagesResponse {
  content?: { type: string; text?: string }[]
}
import fileLoader from '@blockwork/file-loader'
import filterTransform from '@blockwork/filter-transform'
import sortBlock from '@blockwork/sort'
import statistics from '@blockwork/statistics'
import polarsParquetLoad from '@blockwork/polars-parquet-load'
import polarsFilter from '@blockwork/polars-filter'
import polarsAggregate from '@blockwork/polars-aggregate'

/**
 * Walk a loaded workflow and resolve relative `filePath` args against the
 * directory of the workflow file. Absolute paths are left untouched.
 *
 * This lets `demo.blockwork` ship with `./startups.csv` and work without
 * editing paths after clone.
 */
function resolveWorkflowPaths(workflow: Workflow, workflowFilePath: string): Workflow {
  const baseDir = dirname(workflowFilePath)
  const nodes = workflow.nodes.map((node) => {
    const fp = node.args?.filePath
    if (typeof fp === 'string' && fp.length > 0 && !isAbsolute(fp)) {
      return { ...node, args: { ...node.args, filePath: resolvePath(baseDir, fp) } }
    }
    return node
  })
  return { ...workflow, nodes }
}

export function setupIpc(mainWindow: BrowserWindow): () => void {
  const engine = new Engine()
  const registry = createRegistry()
  registry.register(fileLoader)
  registry.register(filterTransform)
  registry.register(sortBlock)
  registry.register(statistics)
  registry.register(polarsParquetLoad)
  registry.register(polarsFilter)
  registry.register(polarsAggregate)
  const store = createFrameStore()

  let currentWorkflow: Workflow | null = null

  // Build async EngineAPI wrapper around the sync native Engine, then route
  // polars:* frame IDs to the sidecar PolarsStore for schema()/dropFrame().
  const rawEngineAPI: EngineAPI = {
    async loadCsv(path, maxRows) {
      return engine.loadCsv(path, maxRows ?? undefined)
    },
    async schema(frameId) {
      // NAPI bindings are auto-generated and stub `schema()` as `any`; cast
      // at the boundary so the rest of the codebase consumes a real shape.
      return engine.schema(frameId) as FrameSchema
    },
    async filter(fid, col, op, val) {
      return engine.filter(fid, col, op, val)
    },
    async aggregate(fid, groupBy, opsJson) {
      return engine.aggregate(fid, groupBy, opsJson)
    },
    async sort(fid, col, asc) {
      return engine.sort(fid, col, asc)
    },
    async toJsonPage(fid, offset, limit) {
      return engine.toJsonPage(fid, offset, limit)
    },
    async getColumnData(fid, col) {
      // NAPI returns `any` here; the contract guarantees `unknown[]`.
      return engine.getColumnData(fid, col) as unknown[]
    },
    async columnNames(fid) {
      return engine.columnNames(fid)
    },
    async rowCount(fid) {
      return engine.rowCount(fid)
    },
    async dropFrame(fid) {
      return engine.dropFrame(fid)
    },
  }
  const engineAPI: EngineAPI = wrapWithPolarsDispatch(rawEngineAPI)

  // --- Engine handlers ---
  ipcMain.handle('engine:loadCsv', (_, path: string, maxRows?: number) =>
    engineAPI.loadCsv(path, maxRows),
  )
  ipcMain.handle('engine:schema', (_, frameId: string) => engineAPI.schema(frameId))
  ipcMain.handle('engine:filter', (_, fid: string, col: string, op: string, val: string) =>
    engineAPI.filter(fid, col, op, val),
  )
  ipcMain.handle('engine:aggregate', (_, fid: string, groupBy: string[], opsJson: string) =>
    engineAPI.aggregate(fid, groupBy, opsJson),
  )
  ipcMain.handle('engine:sort', (_, fid: string, col: string, asc: boolean) =>
    engineAPI.sort(fid, col, asc),
  )
  ipcMain.handle('engine:toJsonPage', (_, fid: string, offset: number, limit: number) =>
    engineAPI.toJsonPage(fid, offset, limit),
  )
  ipcMain.handle('engine:getColumnData', (_, fid: string, col: string) =>
    engineAPI.getColumnData(fid, col),
  )
  ipcMain.handle('engine:columnNames', (_, fid: string) => engineAPI.columnNames(fid))
  ipcMain.handle('engine:rowCount', (_, fid: string) => engineAPI.rowCount(fid))
  ipcMain.handle('engine:dropFrame', (_, fid: string) => engineAPI.dropFrame(fid))

  // --- Workflow handlers ---
  ipcMain.handle('workflow:sync', (_, workflow: Workflow) => {
    currentWorkflow = workflow
  })

  /**
   * Build a schemasObj keyed by nodeId → { port → FrameSchema | null } using
   * the FrameStore as the source of truth. Blocks like file-loader don't know
   * their own output schemas ahead of execution (they return `{ data: null }`
   * from outputSchema()), so we must pull from the store after execute.
   */
  function collectSchemasFromStore(): Record<
    string,
    Record<string, FrameSchema>
  > {
    const schemasObj: Record<string, Record<string, FrameSchema>> = {}
    if (!currentWorkflow) return schemasObj
    for (const node of currentWorkflow.nodes) {
      const outputs = store.getNodeOutputs(node.instanceId)
      const portSchemas: Record<string, FrameSchema> = {}
      for (const [portName, ref] of Object.entries(outputs)) {
        portSchemas[portName] = { columns: ref.columns, rowCount: ref.rowCount }
      }
      if (Object.keys(portSchemas).length > 0) {
        schemasObj[node.instanceId] = portSchemas
      }
    }
    return schemasObj
  }

  ipcMain.handle('workflow:invalidateAndExecute', async (_, nodeId: string) => {
    if (!currentWorkflow) return
    const scheduler = createScheduler(currentWorkflow)
    scheduler.invalidate(nodeId)
    const plan = scheduler.getExecutionPlan()

    // Initial schema propagation from outputSchema() — gives downstream nodes
    // a first guess at their schemas based on static shape inference.
    const schemaGraph = createSchemaGraph(currentWorkflow, registry, store)
    const schemas = schemaGraph.propagate(nodeId)
    const schemasObj: Record<
      string,
      Record<string, FrameSchema | null>
    > = {}
    for (const [key, val] of schemas) schemasObj[key] = val
    mainWindow.webContents.send('workflow:schemasUpdated', schemasObj)

    // Execute
    const executor = createExecutor(engineAPI, registry, store, currentWorkflow, scheduler)
    await executor.executePlan(plan, (nid, status) => {
      mainWindow.webContents.send('workflow:nodeStatus', { nodeId: nid, status })
    })

    // After execute, emit authoritative schemas from the FrameStore so
    // column-select dropdowns populate with real columns.
    mainWindow.webContents.send('workflow:schemasUpdated', collectSchemasFromStore())
    mainWindow.webContents.send('workflow:executionDone')
  })

  ipcMain.handle('workflow:executeAll', async () => {
    if (!currentWorkflow) return
    const scheduler = createScheduler(currentWorkflow)
    for (const node of currentWorkflow.nodes) scheduler.invalidate(node.instanceId)
    const plan = scheduler.getExecutionPlan()

    const schemaGraph = createSchemaGraph(currentWorkflow, registry, store)
    // Propagate from all source nodes (nodes with no incoming connections)
    const sourceNodes = currentWorkflow.nodes.filter(
      (n) => !currentWorkflow!.connections.some((c) => c.to.nodeId === n.instanceId),
    )
    for (const src of sourceNodes) schemaGraph.propagate(src.instanceId)

    const executor = createExecutor(engineAPI, registry, store, currentWorkflow, scheduler)
    await executor.executePlan(plan, (nid, status) => {
      mainWindow.webContents.send('workflow:nodeStatus', { nodeId: nid, status })
    })

    mainWindow.webContents.send('workflow:schemasUpdated', collectSchemasFromStore())
    mainWindow.webContents.send('workflow:executionDone')
  })

  ipcMain.handle('workflow:getAvailableColumns', (_, nodeId: string, portName: string) => {
    if (!currentWorkflow) return []
    const schemaGraph = createSchemaGraph(currentWorkflow, registry, store)
    return schemaGraph.getAvailableColumns(nodeId, portName)
  })

  ipcMain.handle('workflow:saveWorkflow', (_, path: string) => {
    if (!currentWorkflow) throw new Error('No workflow to save')
    const data = JSON.stringify({ version: '1.0', workflow: currentWorkflow }, null, 2)
    writeFileSync(path, data, 'utf-8')
  })

  ipcMain.handle('workflow:loadWorkflow', (_, path: string) => {
    const raw = readFileSync(path, 'utf-8')
    const parsed = JSON.parse(raw)
    currentWorkflow = resolveWorkflowPaths(parsed.workflow as Workflow, path)
    return currentWorkflow
  })

  // --- Registry handlers ---
  ipcMain.handle('registry:listBlocks', () => registry.listBlocks())

  ipcMain.handle(
    'registry:registerDynamic',
    (_, _manifest: BlockManifest, code: string) => {
      const wrappedCode = `
      ${code}
      return typeof block !== 'undefined' ? block : null;
    `
      try {
        const definition = new Function(
          'defineBlock',
          'arg',
          'input',
          'port',
          wrappedCode,
        )(defineBlock, arg, input, port) as BlockDefinition | null
        if (!definition)
          throw new Error('Generated code did not produce a valid block definition')
        registry.register(definition)
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        throw new Error(`Failed to register dynamic block: ${message}`)
      }
    },
  )

  // --- AI handler ---
  ipcMain.handle(
    'ai:generateBlock',
    async (_, description: string, name: string | undefined, apiKey: string) => {
      // SDK types string is populated in Task 7
      const { SDK_TYPES_STRING } = await import('../src/generated/sdk-types-string.js')

      const systemPrompt = `You are a code generator for the Blockwork SDK.
Generate a block using the defineBlock() API.

<sdk-types>
${SDK_TYPES_STRING}
</sdk-types>

RULES:
- Use defineBlock() with input/port builders
- Use ctx.engine methods for all data operations (filter, aggregate, sort, loadCsv)
- Call ctx.setOutput() with the result frameId
- Assign the result of defineBlock() to a variable called "block": const block = defineBlock({...})
- Only use EngineAPI methods — no raw data manipulation
- Do NOT use import/export/require — defineBlock, input, and port are provided as globals

Respond with JSON only (no markdown, no backticks):
{ "manifest": {...}, "code": "..." }`

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 2000,
          system: systemPrompt,
          messages: [
            {
              role: 'user',
              content: `Generate a block for: ${description}${name ? `\nBlock name: ${name}` : ''}`,
            },
          ],
        }),
      })

      if (!response.ok) {
        const text = await response.text()
        throw new Error(`AI API error: ${response.status} — ${text}`)
      }

      const data = (await response.json()) as AnthropicMessagesResponse
      const content = data.content?.[0]?.text
      if (!content) throw new Error('AI returned empty response')

      // Strip markdown fences if the model returned them despite our instructions.
      const cleaned = content
        .replace(/^\s*```(?:json)?\s*\n?/i, '')
        .replace(/\n?\s*```\s*$/i, '')
        .trim()

      const parsed = JSON.parse(cleaned) as {
        manifest: BlockManifest
        code: string
      }
      return { manifest: parsed.manifest, code: parsed.code }
    },
  )

  // --- FS handlers ---
  ipcMain.handle(
    'fs:selectFile',
    async (_, filters?: { name: string; extensions: string[] }[]) => {
      const result = await dialog.showOpenDialog(mainWindow, {
        filters: filters ?? [{ name: 'All Files', extensions: ['*'] }],
        properties: ['openFile'],
      })
      return result.canceled ? null : result.filePaths[0]
    },
  )

  ipcMain.handle(
    'fs:selectSaveFile',
    async (_, filters?: { name: string; extensions: string[] }[]) => {
      const result = await dialog.showSaveDialog(mainWindow, {
        filters: filters ?? [{ name: 'All Files', extensions: ['*'] }],
      })
      return result.canceled ? null : (result.filePath ?? null)
    },
  )

  // Cleanup function
  return () => {
    ipcMain.removeHandler('engine:loadCsv')
    ipcMain.removeHandler('engine:schema')
    ipcMain.removeHandler('engine:filter')
    ipcMain.removeHandler('engine:aggregate')
    ipcMain.removeHandler('engine:sort')
    ipcMain.removeHandler('engine:toJsonPage')
    ipcMain.removeHandler('engine:getColumnData')
    ipcMain.removeHandler('engine:columnNames')
    ipcMain.removeHandler('engine:rowCount')
    ipcMain.removeHandler('engine:dropFrame')
    ipcMain.removeHandler('workflow:sync')
    ipcMain.removeHandler('workflow:invalidateAndExecute')
    ipcMain.removeHandler('workflow:executeAll')
    ipcMain.removeHandler('workflow:getAvailableColumns')
    ipcMain.removeHandler('workflow:saveWorkflow')
    ipcMain.removeHandler('workflow:loadWorkflow')
    ipcMain.removeHandler('registry:listBlocks')
    ipcMain.removeHandler('registry:registerDynamic')
    ipcMain.removeHandler('ai:generateBlock')
    ipcMain.removeHandler('fs:selectFile')
    ipcMain.removeHandler('fs:selectSaveFile')
  }
}
