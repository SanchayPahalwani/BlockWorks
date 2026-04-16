import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { Engine } from '@blockwork/data-engine'
import type { EngineAPI, Workflow, NodeStatus } from '@blockwork/sdk'
import {
  createRegistry,
  createFrameStore,
  createScheduler,
  createExecutor,
  createSchemaGraph,
} from '../src/index.js'
import fileLoader from '@blockwork/file-loader'
import filterTransform from '@blockwork/filter-transform'
import sortBlock from '@blockwork/sort'
import statistics from '@blockwork/statistics'

const SALES_CSV = join(
  __dirname,
  '..',
  '..',
  'data-engine',
  '__test__',
  'fixtures',
  'sales.csv',
)

/**
 * Wraps the sync napi Engine as an async EngineAPI.
 * Every pipeline that uses the real engine goes through this adapter.
 */
function createEngineAdapter(engine: Engine): EngineAPI {
  return {
    async loadCsv(path, maxRows) { return engine.loadCsv(path, maxRows ?? undefined) },
    async schema(frameId) { return engine.schema(frameId) as any },
    async filter(fid, col, op, val) { return engine.filter(fid, col, op, val) },
    async aggregate(fid, groupBy, opsJson) { return engine.aggregate(fid, groupBy, opsJson) },
    async sort(fid, col, asc) { return engine.sort(fid, col, asc) },
    async toJsonPage(fid, offset, limit) { return engine.toJsonPage(fid, offset, limit) },
    async getColumnData(fid, col) { return engine.getColumnData(fid, col) },
    async columnNames(fid) { return engine.columnNames(fid) },
    async rowCount(fid) { return engine.rowCount(fid) },
    async dropFrame(fid) { engine.dropFrame(fid) },
  }
}

interface Harness {
  engine: Engine
  api: EngineAPI
  registry: ReturnType<typeof createRegistry>
  store: ReturnType<typeof createFrameStore>
}

function makeHarness(): Harness {
  const engine = new Engine()
  const api = createEngineAdapter(engine)
  const registry = createRegistry()
  registry.register(fileLoader)
  registry.register(filterTransform)
  registry.register(sortBlock)
  registry.register(statistics)
  const store = createFrameStore()
  return { engine, api, registry, store }
}

async function runWorkflow(
  h: Harness,
  workflow: Workflow,
  invalidate: string[] | 'all',
): Promise<Map<string, NodeStatus>> {
  const scheduler = createScheduler(workflow)
  const toInvalidate = invalidate === 'all'
    ? workflow.nodes.map((n) => n.instanceId)
    : invalidate
  for (const id of toInvalidate) scheduler.invalidate(id)
  const plan = scheduler.getExecutionPlan()

  const schemaGraph = createSchemaGraph(workflow, h.registry, h.store)
  const sources = workflow.nodes.filter(
    (n) => !workflow.connections.some((c) => c.to.nodeId === n.instanceId),
  )
  for (const src of sources) schemaGraph.propagate(src.instanceId)

  const executor = createExecutor(h.api, h.registry, h.store, workflow, scheduler)
  const statuses = new Map<string, NodeStatus>()
  await executor.executePlan(plan, (nodeId, status) => {
    statuses.set(nodeId, status)
  })
  return statuses
}

describe('Integration: full pipeline', () => {
  it('load → filter → aggregate produces correct European product sums', async () => {
    const h = makeHarness()
    const workflow: Workflow = {
      id: 'test-wf',
      name: 'Full pipeline',
      nodes: [
        { instanceId: 'A', blockId: '@blockwork/file-loader',      args: { filePath: SALES_CSV, maxRows: 100 }, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@blockwork/filter-transform', args: { column: 'region', operator: 'eq', value: 'Europe' }, position: { x: 0, y: 0 } },
        { instanceId: 'C', blockId: '@blockwork/statistics',       args: { groupBy: 'product', column: 'price', function: 'Sum' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' },     to: { nodeId: 'B', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'filtered' }, to: { nodeId: 'C', port: 'data' } },
      ],
    }

    const statuses = await runWorkflow(h, workflow, 'all')

    expect(statuses.get('A')?.state).toBe('completed')
    expect(statuses.get('B')?.state).toBe('completed')
    expect(statuses.get('C')?.state).toBe('completed')

    const cStatus = statuses.get('C') as Extract<NodeStatus, { state: 'completed' }>
    const outId = cStatus.outputFrameIds.stats
    expect(outId).toBeTruthy()

    const rows = JSON.parse(await h.api.toJsonPage(outId, 0, 100)) as Array<Record<string, unknown>>
    // sales.csv Europe rows:
    //   Widget 29.99, Gadget 49.99, Widget 29.99, Gadget 49.99   → Widget=59.98, Gadget=99.98
    const widget = rows.find((r) => r.product === 'Widget')
    const gadget = rows.find((r) => r.product === 'Gadget')
    expect(widget).toBeDefined()
    expect(gadget).toBeDefined()
    expect(widget!.sum_price as number).toBeCloseTo(59.98, 2)
    expect(gadget!.sum_price as number).toBeCloseTo(99.98, 2)
  })

  it('validation error blocks downstream nodes', async () => {
    const h = makeHarness()
    const workflow: Workflow = {
      id: 'test-wf-2',
      name: 'Missing filter column',
      nodes: [
        { instanceId: 'A', blockId: '@blockwork/file-loader',      args: { filePath: SALES_CSV }, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@blockwork/filter-transform', args: { operator: 'eq', value: 'Europe' }, position: { x: 0, y: 0 } }, // column missing
        { instanceId: 'C', blockId: '@blockwork/statistics',       args: { groupBy: 'product', column: 'price', function: 'Sum' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' },     to: { nodeId: 'B', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'filtered' }, to: { nodeId: 'C', port: 'data' } },
      ],
    }

    const statuses = await runWorkflow(h, workflow, 'all')

    expect(statuses.get('A')?.state).toBe('completed')
    expect(statuses.get('B')?.state).toBe('validationError')
    expect(statuses.get('C')?.state).toBe('blocked')
  })

  it('schema propagation exposes CSV columns to downstream blocks', async () => {
    const h = makeHarness()
    const workflow: Workflow = {
      id: 'test-wf-3',
      name: 'Schema propagation',
      nodes: [
        { instanceId: 'A', blockId: '@blockwork/file-loader',      args: { filePath: SALES_CSV }, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@blockwork/filter-transform', args: { column: 'region', operator: 'eq', value: 'Europe' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'B', port: 'data' } },
      ],
    }

    // Execute A only so that the CSV schema is populated in the store
    await runWorkflow(h, workflow, ['A'])

    const schemaGraph = createSchemaGraph(workflow, h.registry, h.store)
    const columns = schemaGraph.getAvailableColumns('B', 'data')
    const names = columns.map((c) => c.name)
    expect(names).toEqual(['date', 'product', 'region', 'quantity', 'price'])
  })

  it('changing filter value re-executes only filter + downstream', async () => {
    const h = makeHarness()
    const baseWorkflow: Workflow = {
      id: 'test-wf-4',
      name: 'Re-execution',
      nodes: [
        { instanceId: 'A', blockId: '@blockwork/file-loader',      args: { filePath: SALES_CSV }, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@blockwork/filter-transform', args: { column: 'region', operator: 'eq', value: 'Europe' }, position: { x: 0, y: 0 } },
        { instanceId: 'C', blockId: '@blockwork/statistics',       args: { groupBy: 'product', column: 'price', function: 'Sum' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' },     to: { nodeId: 'B', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'filtered' }, to: { nodeId: 'C', port: 'data' } },
      ],
    }

    // Initial execution with 'Europe'
    const initial = await runWorkflow(h, baseWorkflow, 'all')
    expect(initial.get('C')?.state).toBe('completed')
    const firstFrameId = (initial.get('A') as Extract<NodeStatus, { state: 'completed' }>).outputFrameIds.data
    expect(firstFrameId).toBeTruthy()

    // Flip filter to 'Asia', invalidate B only — A should be skipped in the plan
    const asiaWorkflow: Workflow = {
      ...baseWorkflow,
      nodes: baseWorkflow.nodes.map((n) =>
        n.instanceId === 'B' ? { ...n, args: { ...n.args, value: 'Asia' } } : n,
      ),
    }
    const scheduler = createScheduler(asiaWorkflow)
    scheduler.invalidate('B')
    const plan = scheduler.getExecutionPlan()
    const planNodes = plan.levels.flat()
    expect(planNodes).toContain('B')
    expect(planNodes).toContain('C')
    expect(planNodes).not.toContain('A')

    // Run the partial plan
    const executor = createExecutor(h.api, h.registry, h.store, asiaWorkflow, scheduler)
    const statuses = new Map<string, NodeStatus>()
    await executor.executePlan(plan, (id, s) => statuses.set(id, s))

    expect(statuses.get('B')?.state).toBe('completed')
    expect(statuses.get('C')?.state).toBe('completed')

    // Verify Asia output has Asian products (Widget, Gadget, Doohickey all appear in Asia rows)
    const cStatus = statuses.get('C') as Extract<NodeStatus, { state: 'completed' }>
    const rows = JSON.parse(await h.api.toJsonPage(cStatus.outputFrameIds.stats, 0, 100)) as Array<Record<string, unknown>>
    const products = rows.map((r) => r.product as string)
    expect(products).toContain('Widget')
  })

  it('re-executing a node drops its old output frame', async () => {
    const h = makeHarness()
    const workflow: Workflow = {
      id: 'test-wf-5',
      name: 'Frame cleanup',
      nodes: [
        { instanceId: 'A', blockId: '@blockwork/file-loader',      args: { filePath: SALES_CSV }, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@blockwork/filter-transform', args: { column: 'region', operator: 'eq', value: 'Europe' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'B', port: 'data' } },
      ],
    }

    await runWorkflow(h, workflow, 'all')
    const firstRef = h.store.get('B', 'filtered')
    expect(firstRef).toBeTruthy()
    const firstFrameId = firstRef!.frameId

    // Change filter value and re-run B
    const updatedWorkflow: Workflow = {
      ...workflow,
      nodes: workflow.nodes.map((n) =>
        n.instanceId === 'B' ? { ...n, args: { ...n.args, value: 'Asia' } } : n,
      ),
    }
    await runWorkflow(h, updatedWorkflow, ['B'])

    const secondRef = h.store.get('B', 'filtered')
    expect(secondRef).toBeTruthy()
    expect(secondRef!.frameId).not.toBe(firstFrameId)

    // The old frame should have been dropped from the engine
    expect(() => h.engine.schema(firstFrameId)).toThrow()
  })

  it('empty workflow executes without error', async () => {
    const h = makeHarness()
    const workflow: Workflow = {
      id: 'test-wf-6',
      name: 'Empty',
      nodes: [],
      connections: [],
    }
    const statuses = await runWorkflow(h, workflow, 'all')
    expect(statuses.size).toBe(0)
  })
})
