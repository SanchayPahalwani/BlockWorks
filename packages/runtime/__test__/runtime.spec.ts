import { describe, it, expect } from 'vitest'
import { createRegistry, createScheduler, createExecutor, createFrameStore } from '../src/index.js'
import { defineBlock, arg, port } from '@blockwork/sdk'
import type { EngineAPI, NodeStatus, Workflow } from '@blockwork/sdk'

// ---------------------------------------------------------------------------
// MockEngine — Map-based EngineAPI, no Rust dependency
// ---------------------------------------------------------------------------

function createMockEngine(): EngineAPI {
  const frames = new Map<
    string,
    { columns: { name: string; dtype: string }[]; rowCount: number }
  >()
  let nextId = 0

  return {
    async loadCsv(): Promise<string> {
      const id = `mock_${nextId++}`
      frames.set(id, {
        columns: [
          { name: 'a', dtype: 'Int64' },
          { name: 'b', dtype: 'String' },
        ],
        rowCount: 5,
      })
      return id
    },
    async schema(frameId: string) {
      const f = frames.get(frameId)
      if (!f) throw new Error(`Frame not found: ${frameId}`)
      return f as any
    },
    async filter(frameId: string) {
      const f = frames.get(frameId)
      if (!f) throw new Error(`Frame not found: ${frameId}`)
      const id = `mock_${nextId++}`
      frames.set(id, { ...f, rowCount: Math.floor(f.rowCount / 2) })
      return id
    },
    async aggregate() {
      const id = `mock_${nextId++}`
      frames.set(id, {
        columns: [
          { name: 'group', dtype: 'String' },
          { name: 'sum_a', dtype: 'Float64' },
        ],
        rowCount: 2,
      })
      return id
    },
    async sort(frameId: string) {
      return frameId
    },
    async getColumnData() {
      return [1, 2, 3]
    },
    async toJsonPage() {
      return '[]'
    },
    async columnNames(frameId: string) {
      const f = frames.get(frameId)
      return f ? f.columns.map((c) => c.name) : []
    },
    async rowCount(frameId: string) {
      const f = frames.get(frameId)
      return f ? f.rowCount : 0
    },
    async dropFrame(frameId: string) {
      frames.delete(frameId)
    },
  }
}

// ---------------------------------------------------------------------------
// Test blocks
// ---------------------------------------------------------------------------

const sourceBlock = defineBlock({
  id: '@test/source',
  version: '0.1.0',
  name: 'Source',
  description: 'Loads data',
  inputs: {},
  outputs: { data: port.flexible() },
  args: {},
  async run(ctx) {
    const frameId = await ctx.engine.loadCsv('fake.csv')
    ctx.setOutput('data', frameId)
  },
})

const passthroughBlock = defineBlock({
  id: '@test/passthrough',
  version: '0.1.0',
  name: 'Passthrough',
  description: 'Passes data through',
  inputs: { data: port.flexible() },
  outputs: { out: port.flexible() },
  args: {},
  async run(ctx) {
    const input = ctx.getInput('data')
    if (input) ctx.setOutput('out', input.frameId)
  },
})

const validatingBlock = defineBlock({
  id: '@test/validating',
  version: '0.1.0',
  name: 'Validating',
  description: 'Validates args',
  inputs: { data: port.flexible() },
  outputs: { out: port.flexible() },
  args: { required: arg.string({ label: 'Required' }) },
  validate(args) {
    if (!args.required) return [{ arg: 'required', message: 'Required field' }]
    return []
  },
  async run(ctx) {
    const input = ctx.getInput('data')
    if (input) ctx.setOutput('out', input.frameId)
  },
})

// ---------------------------------------------------------------------------
// Registry tests
// ---------------------------------------------------------------------------

describe('Registry', () => {
  it('registers and lists blocks', () => {
    const reg = createRegistry()
    reg.register(sourceBlock)
    reg.register(passthroughBlock)
    expect(reg.listBlocks()).toHaveLength(2)
  })

  it('rejects block with missing id', () => {
    const reg = createRegistry()
    const bad = {
      manifest: { id: '', version: '0.1.0', name: 'Bad', description: '', inputs: [], outputs: [], args: [] },
      factory: () => ({ run: async () => {} }),
    }
    expect(() => reg.register(bad as any)).toThrow('id')
  })

  it('rejects factory without run method', () => {
    const reg = createRegistry()
    const bad = {
      manifest: { id: 'bad/block', version: '0.1.0', name: 'Bad', description: '', inputs: [], outputs: [], args: [] },
      factory: () => ({}) as any,
    }
    expect(() => reg.register(bad as any)).toThrow('run() method')
  })

  it('throws when instantiating unknown block', () => {
    const reg = createRegistry()
    expect(() => reg.instantiate('nonexistent')).toThrow('not registered')
  })
})

// ---------------------------------------------------------------------------
// Scheduler tests
// ---------------------------------------------------------------------------

describe('Scheduler', () => {
  it('produces correct levels for chain A→B→C', () => {
    const workflow: Workflow = {
      id: 'wf1',
      name: 'Test',
      nodes: [
        { instanceId: 'A', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'C', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'B', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'out' }, to: { nodeId: 'C', port: 'data' } },
      ],
    }
    const sched = createScheduler(workflow)
    sched.invalidate('A')
    const plan = sched.getExecutionPlan()
    expect(plan.levels).toEqual([['A'], ['B'], ['C']])
  })

  it('produces parallel levels for A→C, B→C', () => {
    const workflow: Workflow = {
      id: 'wf2',
      name: 'Test',
      nodes: [
        { instanceId: 'A', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'C', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'C', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'data' }, to: { nodeId: 'C', port: 'data2' } },
      ],
    }
    const sched = createScheduler(workflow)
    sched.invalidate('A')
    sched.invalidate('B')
    const plan = sched.getExecutionPlan()
    expect(plan.levels).toHaveLength(2)
    expect(plan.levels[0]).toHaveLength(2)
    expect(plan.levels[0]).toEqual(expect.arrayContaining(['A', 'B']))
    expect(plan.levels[1]).toEqual(['C'])
  })

  it('invalidate cascades downstream', () => {
    const workflow: Workflow = {
      id: 'wf3',
      name: 'Test',
      nodes: [
        { instanceId: 'A', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'C', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'B', port: 'data' } },
        { id: 'c2', from: { nodeId: 'B', port: 'out' }, to: { nodeId: 'C', port: 'data' } },
      ],
    }
    const sched = createScheduler(workflow)
    sched.invalidate('A')
    const plan = sched.getExecutionPlan()
    // All three nodes should be in the plan
    const allNodes = plan.levels.flat()
    expect(allNodes).toHaveLength(3)
    expect(allNodes).toEqual(expect.arrayContaining(['A', 'B', 'C']))
  })

  it('validates connections — rejects cycles', () => {
    const workflow: Workflow = {
      id: 'wf4',
      name: 'Test',
      nodes: [
        { instanceId: 'A', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'B', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'A', port: 'data' }, to: { nodeId: 'B', port: 'data' } },
      ],
    }
    const sched = createScheduler(workflow)
    // B→A would create a cycle since A→B already exists
    expect(sched.validateConnection('B', 'A')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Executor tests
// ---------------------------------------------------------------------------

describe('Executor', () => {
  it('runs 2-node pipeline', async () => {
    const engine = createMockEngine()
    const reg = createRegistry()
    reg.register(sourceBlock)
    reg.register(passthroughBlock)

    const workflow: Workflow = {
      id: 'wf-exec1',
      name: 'Test',
      nodes: [
        { instanceId: 'src', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        { instanceId: 'pass', blockId: '@test/passthrough', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'src', port: 'data' }, to: { nodeId: 'pass', port: 'data' } },
      ],
    }

    const store = createFrameStore()
    const sched = createScheduler(workflow)
    const exec = createExecutor(engine, reg, store, workflow, sched)

    sched.invalidate('src')
    const plan = sched.getExecutionPlan()

    const statuses: Array<{ nodeId: string; status: NodeStatus }> = []
    const result = await exec.executePlan(plan, (nodeId, status) => {
      statuses.push({ nodeId, status })
    })

    // Both should have completed
    const srcStatus = result.get('src')!
    const passStatus = result.get('pass')!
    expect(srcStatus.state).toBe('completed')
    expect(passStatus.state).toBe('completed')

    // Both should have outputFrameIds
    if (srcStatus.state === 'completed') {
      expect(srcStatus.outputFrameIds).toHaveProperty('data')
    }
    if (passStatus.state === 'completed') {
      expect(passStatus.outputFrameIds).toHaveProperty('out')
    }
  })

  it('handles validation errors and blocks downstream', async () => {
    const engine = createMockEngine()
    const reg = createRegistry()
    reg.register(sourceBlock)
    reg.register(validatingBlock)

    const workflow: Workflow = {
      id: 'wf-exec2',
      name: 'Test',
      nodes: [
        { instanceId: 'src', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
        {
          instanceId: 'val',
          blockId: '@test/validating',
          args: { required: '' },  // empty → validation error
          position: { x: 0, y: 0 },
        },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'src', port: 'data' }, to: { nodeId: 'val', port: 'data' } },
      ],
    }

    const store = createFrameStore()
    const sched = createScheduler(workflow)
    const exec = createExecutor(engine, reg, store, workflow, sched)

    sched.invalidate('src')
    const plan = sched.getExecutionPlan()

    const result = await exec.executePlan(plan, () => {})

    const srcStatus = result.get('src')!
    const valStatus = result.get('val')!
    expect(srcStatus.state).toBe('completed')
    expect(valStatus.state).toBe('validationError')
    if (valStatus.state === 'validationError') {
      expect(valStatus.errors).toHaveLength(1)
      expect(valStatus.errors[0].message).toBe('Required field')
    }
  })

  it('completed status includes outputFrameIds', async () => {
    const engine = createMockEngine()
    const reg = createRegistry()
    reg.register(sourceBlock)

    const workflow: Workflow = {
      id: 'wf-exec3',
      name: 'Test',
      nodes: [
        { instanceId: 'src', blockId: '@test/source', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [],
    }

    const store = createFrameStore()
    const sched = createScheduler(workflow)
    const exec = createExecutor(engine, reg, store, workflow, sched)

    sched.invalidate('src')
    const plan = sched.getExecutionPlan()

    const result = await exec.executePlan(plan, () => {})

    const srcStatus = result.get('src')!
    expect(srcStatus.state).toBe('completed')
    if (srcStatus.state === 'completed') {
      expect(srcStatus.outputFrameIds).toBeDefined()
      expect(srcStatus.outputFrameIds.data).toMatch(/^mock_/)
    }
  })

  it('completed status carries outputRowCounts per output port', async () => {
    const engine = createMockEngine()
    const reg = createRegistry()
    const fileLoaderBlock = defineBlock({
      id: '@test/file-loader',
      version: '0.1.0',
      name: 'File Loader',
      description: 'Loads a CSV',
      inputs: {},
      outputs: { out: port.flexible() },
      args: {},
      async run(ctx) {
        const frameId = await ctx.engine.loadCsv('fake.csv')
        ctx.setOutput('out', frameId)
      },
    })
    reg.register(fileLoaderBlock)

    const workflow: Workflow = {
      id: 'wf-exec4',
      name: 'Test',
      nodes: [
        { instanceId: 'src', blockId: '@test/file-loader', args: {}, position: { x: 0, y: 0 } },
      ],
      connections: [],
    }

    const store = createFrameStore()
    const sched = createScheduler(workflow)
    const exec = createExecutor(engine, reg, store, workflow, sched)

    sched.invalidate('src')
    const plan = sched.getExecutionPlan()

    const result = await exec.executePlan(plan, () => {})

    const srcStatus = result.get('src')!
    expect(srcStatus.state).toBe('completed')
    if (srcStatus.state === 'completed') {
      expect(srcStatus.outputRowCounts).toBeDefined()
      expect(srcStatus.outputRowCounts.out).toBe(5)
    }
  })
})
