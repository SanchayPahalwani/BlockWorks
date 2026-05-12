import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { Engine } from '@blockwork/data-engine'
import type { EngineAPI, NodeStatus, Workflow } from '@blockwork/sdk'
import {
  createRegistry,
  createFrameStore,
  createScheduler,
  createExecutor,
  createSchemaGraph,
  wrapWithPolarsDispatch,
  polarsStore,
} from '../src/index.js'
// Relative imports avoid a turbo build-graph cycle (runtime ↔ polars-* via
// devDeps); the integration test loads each block's source directly.
import polarsLoad from '../../../blocks/polars-parquet-load/index.js'
import polarsFilter from '../../../blocks/polars-filter/index.js'
import polarsAggregate from '../../../blocks/polars-aggregate/index.js'

const PARQUET = join(__dirname, '..', '..', '..', 'fixtures', 'cell-expression-100k.parquet')

function makeAdapter(engine: Engine): EngineAPI {
  const raw: EngineAPI = {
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
  return wrapWithPolarsDispatch(raw)
}

describe('end-to-end polars pipeline', () => {
  it('load(100K parquet) → filter(tissue=tumor) → aggregate(mean count by gene) → engine frame', async () => {
    polarsStore.clear()
    const engine = new Engine()
    const api = makeAdapter(engine)
    const registry = createRegistry()
    registry.register(polarsLoad)
    registry.register(polarsFilter)
    registry.register(polarsAggregate)
    const store = createFrameStore()

    const workflow: Workflow = {
      id: 'polars-e2e',
      name: 'Polars end-to-end',
      nodes: [
        { instanceId: 'L', blockId: '@blockwork/polars-parquet-load', args: { filePath: PARQUET }, position: { x: 0, y: 0 } },
        { instanceId: 'F', blockId: '@blockwork/polars-filter', args: { column: 'tissue', operator: 'eq', value: 'tumor' }, position: { x: 0, y: 0 } },
        { instanceId: 'A', blockId: '@blockwork/polars-aggregate', args: { groupBy: 'gene', column: 'count', function: 'Mean' }, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'L', port: 'out' }, to: { nodeId: 'F', port: 'in' } },
        { id: 'c2', from: { nodeId: 'F', port: 'out' }, to: { nodeId: 'A', port: 'in' } },
      ],
    }

    const scheduler = createScheduler(workflow)
    for (const n of workflow.nodes) scheduler.invalidate(n.instanceId)
    const plan = scheduler.getExecutionPlan()

    const schemaGraph = createSchemaGraph(workflow, registry, store)
    schemaGraph.propagate('L')

    const executor = createExecutor(api, registry, store, workflow, scheduler)
    const statuses = new Map<string, NodeStatus>()
    await executor.executePlan(plan, (nodeId, status) => { statuses.set(nodeId, status) })

    expect(statuses.get('L')?.state).toBe('completed')
    expect(statuses.get('F')?.state).toBe('completed')
    expect(statuses.get('A')?.state).toBe('completed')

    // The canvas badge reads NodeStatus.outputRowCounts; for lazy polars
    // blocks this must reflect the real count, not 0.
    const lStatus = statuses.get('L')
    const fStatus = statuses.get('F')
    if (lStatus?.state !== 'completed' || fStatus?.state !== 'completed') throw new Error('unreachable')
    expect(lStatus.outputRowCounts.out).toBe(100_000)
    expect(fStatus.outputRowCounts.out).toBeGreaterThan(0)
    expect(fStatus.outputRowCounts.out).toBeLessThanOrEqual(lStatus.outputRowCounts.out)

    const aggOut = store.get('A', 'out')
    expect(aggOut).not.toBeNull()
    expect(aggOut!.rowCount).toBeGreaterThan(0)
    const cols = aggOut!.columns.map((c) => c.name).sort()
    expect(cols).toEqual(['Mean_count', 'gene'])
  })
})
