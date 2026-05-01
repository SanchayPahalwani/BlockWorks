import { describe, it, expect } from 'vitest'
import { defineBlock, arg, port } from '../src/index.js'
import type { BlockworkIPC, NodeStatus } from '../src/index.js'

describe('SDK contract tests', () => {
  // -----------------------------------------------------------------------
  // 1. defineBlock() produces a valid BlockDefinition
  // -----------------------------------------------------------------------
  it('defineBlock() produces a valid BlockDefinition', () => {
    const block = defineBlock({
      id: 'test/hello',
      version: '1.0.0',
      name: 'Hello Block',
      description: 'A test block',
      inputs: { data: port.flexible('input') },
      outputs: { result: port.flexible('output') },
      args: { greeting: arg.string({ label: 'Greeting' }) },
      async run() {},
    })

    expect(block.manifest).toBeDefined()
    expect(block.manifest.id).toBe('test/hello')
    expect(block.manifest.name).toBe('Hello Block')
    expect(typeof block.factory).toBe('function')
  })

  // -----------------------------------------------------------------------
  // 2. factory returns a BlockModel with run method
  // -----------------------------------------------------------------------
  it('factory returns a BlockModel with run method', () => {
    const block = defineBlock({
      id: 'test/minimal',
      version: '0.1.0',
      name: 'Minimal',
      description: 'Minimal block',
      inputs: {},
      outputs: {},
      args: {},
      async run() {},
    })

    const model = block.factory()
    expect(model).toBeDefined()
    expect(typeof model.run).toBe('function')
  })

  // -----------------------------------------------------------------------
  // 3. manifest converts record ports to arrays with names
  // -----------------------------------------------------------------------
  it('manifest converts record ports to arrays with names', () => {
    const block = defineBlock({
      id: 'test/ports',
      version: '0.1.0',
      name: 'Ports Test',
      description: 'Tests port conversion',
      inputs: {
        left: port.flexible('Left input'),
        right: port.flexible('Right input'),
      },
      outputs: { merged: port.flexible('Merged output') },
      args: {},
      async run() {},
    })

    expect(Array.isArray(block.manifest.inputs)).toBe(true)
    expect(block.manifest.inputs).toHaveLength(2)

    const names = block.manifest.inputs.map((p) => p.name)
    expect(names).toContain('left')
    expect(names).toContain('right')

    // Each entry should have a name field
    for (const input of block.manifest.inputs) {
      expect(typeof input.name).toBe('string')
    }
  })

  // -----------------------------------------------------------------------
  // 4. manifest converts record args to arrays with names
  // -----------------------------------------------------------------------
  it('manifest converts record args to arrays with names', () => {
    const block = defineBlock({
      id: 'test/args',
      version: '0.1.0',
      name: 'Args Test',
      description: 'Tests arg conversion',
      inputs: { data: port.flexible() },
      outputs: {},
      args: {
        column: arg.columnSelect('data', { label: 'Column' }),
        op: arg.enum(['eq', 'neq', 'gt'] as const, { label: 'Operator' }),
        value: arg.string({ label: 'Value', required: true }),
      },
      async run() {},
    })

    expect(Array.isArray(block.manifest.args)).toBe(true)
    expect(block.manifest.args).toHaveLength(3)

    const argNames = block.manifest.args.map((a) => a.name)
    expect(argNames).toContain('column')
    expect(argNames).toContain('op')
    expect(argNames).toContain('value')

    // Verify types are preserved
    const columnArg = block.manifest.args.find((a) => a.name === 'column')!
    expect(columnArg.type).toBe('columnSelect')

    const opArg = block.manifest.args.find((a) => a.name === 'op')!
    expect(opArg.type).toBe('enum')

    const valueArg = block.manifest.args.find((a) => a.name === 'value')!
    expect(valueArg.type).toBe('string')
  })

  // -----------------------------------------------------------------------
  // 5. outputSchema receives correct InputSchemaMap shape
  // -----------------------------------------------------------------------
  it('outputSchema receives correct InputSchemaMap shape', () => {
    let receivedInputs: unknown = null

    const block = defineBlock({
      id: 'test/schema',
      version: '0.1.0',
      name: 'Schema Test',
      description: 'Tests outputSchema',
      inputs: { source: port.flexible('Source') },
      outputs: { out: port.flexible('Output') },
      args: { flag: arg.boolean({ default: true }) },
      outputSchema(inputs, _args) {
        receivedInputs = inputs
        return { out: inputs.source }
      },
      async run() {},
    })

    const model = block.factory()
    expect(model.outputSchema).toBeDefined()

    const testSchema = {
      columns: [{ name: 'id', dtype: 'Int64' as const }],
      rowCount: 42,
    }

    const result = model.outputSchema!(
      { source: testSchema },
      { flag: true },
    )

    // Verify it received the input schemas and could access them
    expect(receivedInputs).toBeDefined()
    expect((receivedInputs as Record<string, unknown>).source).toBe(testSchema)

    // Verify the output schema was returned correctly
    expect(result.out).toBe(testSchema)
  })

  // -----------------------------------------------------------------------
  // 6. NodeStatus completed includes outputFrameIds
  // -----------------------------------------------------------------------
  it('NodeStatus completed includes outputFrameIds', () => {
    const status: NodeStatus = {
      state: 'completed',
      durationMs: 123,
      outputFrameIds: { result: 'frame-abc' },
      outputRowCounts: { result: 42 },
    }

    expect(status.state).toBe('completed')
    if (status.state === 'completed') {
      expect(status.outputFrameIds).toEqual({ result: 'frame-abc' })
      expect(status.durationMs).toBe(123)
      expect(status.outputRowCounts).toEqual({ result: 42 })
    }
  })

  // -----------------------------------------------------------------------
  // 7. BlockworkIPC contract is self-consistent
  // -----------------------------------------------------------------------
  it('BlockworkIPC contract is self-consistent', () => {
    // This function accepts a BlockworkIPC and accesses every namespace.
    // It's a compile-time check that doubles as a runtime test — if the
    // types break, this file won't compile.
    function verifyIpcShape(ipc: BlockworkIPC): string[] {
      const methods: string[] = []

      // engine namespace
      methods.push(typeof ipc.engine.loadCsv)
      methods.push(typeof ipc.engine.schema)
      methods.push(typeof ipc.engine.filter)
      methods.push(typeof ipc.engine.aggregate)
      methods.push(typeof ipc.engine.sort)
      methods.push(typeof ipc.engine.toJsonPage)
      methods.push(typeof ipc.engine.getColumnData)
      methods.push(typeof ipc.engine.columnNames)
      methods.push(typeof ipc.engine.rowCount)
      methods.push(typeof ipc.engine.dropFrame)

      // workflow namespace
      methods.push(typeof ipc.workflow.sync)
      methods.push(typeof ipc.workflow.invalidateAndExecute)
      methods.push(typeof ipc.workflow.executeAll)
      methods.push(typeof ipc.workflow.getAvailableColumns)
      methods.push(typeof ipc.workflow.saveWorkflow)
      methods.push(typeof ipc.workflow.loadWorkflow)
      methods.push(typeof ipc.workflow.onNodeStatus)
      methods.push(typeof ipc.workflow.onSchemasUpdated)
      methods.push(typeof ipc.workflow.onExecutionDone)

      // registry namespace
      methods.push(typeof ipc.registry.listBlocks)
      methods.push(typeof ipc.registry.registerDynamic)

      // ai namespace
      methods.push(typeof ipc.ai.generateBlock)

      // fs namespace
      methods.push(typeof ipc.fs.selectFile)
      methods.push(typeof ipc.fs.selectSaveFile)

      return methods
    }

    // Create a mock IPC to exercise the function at runtime
    const mockIpc: BlockworkIPC = {
      engine: {
        loadCsv: async () => '',
        schema: async () => ({ columns: [], rowCount: 0 }),
        filter: async () => '',
        aggregate: async () => '',
        sort: async () => '',
        toJsonPage: async () => '',
        getColumnData: async () => [],
        columnNames: async () => [],
        rowCount: async () => 0,
        dropFrame: async () => {},
      },
      workflow: {
        sync: async () => {},
        invalidateAndExecute: async () => {},
        executeAll: async () => {},
        getAvailableColumns: async () => [],
        saveWorkflow: async () => {},
        loadWorkflow: async () => ({ nodes: [], connections: [] }),
        onNodeStatus: () => () => {},
        onSchemasUpdated: () => () => {},
        onExecutionDone: () => () => {},
      },
      registry: {
        listBlocks: async () => [],
        registerDynamic: async () => {},
      },
      ai: {
        generateBlock: async () => ({
          manifest: {
            id: '',
            version: '',
            name: '',
            description: '',
            inputs: [],
            outputs: [],
            args: [],
          },
          code: '',
        }),
      },
      fs: {
        selectFile: async () => null,
        selectSaveFile: async () => null,
      },
    }

    const result = verifyIpcShape(mockIpc)
    // Every method access should return 'function'
    expect(result.every((t) => t === 'function')).toBe(true)
    expect(result.length).toBe(24) // total method count across all namespaces
  })
})
