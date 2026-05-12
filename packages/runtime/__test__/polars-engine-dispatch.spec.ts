import { describe, it, expect, beforeEach } from 'vitest'
import pl from 'nodejs-polars'
import type { EngineAPI } from '@blockwork/sdk'
import { polarsStore } from '../src/polars-store.js'
import { wrapWithPolarsDispatch } from '../src/engine-polars-dispatch.js'

interface FakeEngine extends EngineAPI {
  _dropped: string[]
  _toJsonPageCalls: Array<{ id: string; offset: number; limit: number }>
}

function fakeEngine(): FakeEngine {
  const dropped: string[] = []
  const toJsonPageCalls: Array<{ id: string; offset: number; limit: number }> = []
  return {
    async loadCsv() { return 'engine-1' },
    async schema() { return { columns: [{ name: 'x', dtype: 'Int64' }], rowCount: 5 } },
    async filter() { return 'engine-2' },
    async aggregate() { return 'engine-3' },
    async sort() { return 'engine-4' },
    async toJsonPage(id, offset, limit) {
      toJsonPageCalls.push({ id, offset, limit })
      return '[{"x":42}]'
    },
    async getColumnData() { return [] },
    async columnNames() { return ['x'] },
    async rowCount() { return 5 },
    async dropFrame(id) { dropped.push(id) },
    _dropped: dropped,
    _toJsonPageCalls: toJsonPageCalls,
  }
}

describe('wrapWithPolarsDispatch', () => {
  beforeEach(() => polarsStore.clear())

  it('routes engine.schema() for polars IDs to the polars store', async () => {
    const lf = pl.DataFrame({ gene: ['A'], count: [1] }).lazy()
    const polarsId = polarsStore.set(lf)
    const wrapped = wrapWithPolarsDispatch(fakeEngine())
    const schema = await wrapped.schema(polarsId)
    expect(schema.columns.map((c) => c.name).sort()).toEqual(['count', 'gene'])
    expect(schema.rowCount).toBe(1)
  })

  it('routes engine.schema() for plain IDs to the inner engine', async () => {
    const wrapped = wrapWithPolarsDispatch(fakeEngine())
    const schema = await wrapped.schema('engine-frame-1')
    expect(schema.columns[0].name).toBe('x')
    expect(schema.rowCount).toBe(5)
  })

  it('routes engine.dropFrame() for polars IDs to the polars store', async () => {
    const polarsId = polarsStore.set(pl.DataFrame({ a: [1] }).lazy())
    const inner = fakeEngine()
    const wrapped = wrapWithPolarsDispatch(inner)
    await wrapped.dropFrame(polarsId)
    expect(polarsStore.get(polarsId)).toBeNull()
    expect(inner._dropped).not.toContain(polarsId)
  })

  it('routes engine.dropFrame() for plain IDs to the inner engine', async () => {
    const inner = fakeEngine()
    const wrapped = wrapWithPolarsDispatch(inner)
    await wrapped.dropFrame('engine-frame-7')
    expect(inner._dropped).toEqual(['engine-frame-7'])
  })

  it('routes engine.toJsonPage() for polars IDs to the polars store as row objects', async () => {
    const lf = pl.DataFrame({ gene: ['A', 'B', 'C'], count: [1, 2, 3] }).lazy()
    const polarsId = polarsStore.set(lf)
    const inner = fakeEngine()
    const wrapped = wrapWithPolarsDispatch(inner)
    const json = await wrapped.toJsonPage(polarsId, 0, 2)
    expect(JSON.parse(json)).toEqual([
      { gene: 'A', count: 1 },
      { gene: 'B', count: 2 },
    ])
    expect(inner._toJsonPageCalls).toEqual([])
  })

  it('routes engine.toJsonPage() for plain IDs to the inner engine', async () => {
    const inner = fakeEngine()
    const wrapped = wrapWithPolarsDispatch(inner)
    const json = await wrapped.toJsonPage('engine-frame-9', 0, 100)
    expect(json).toBe('[{"x":42}]')
    expect(inner._toJsonPageCalls).toEqual([{ id: 'engine-frame-9', offset: 0, limit: 100 }])
  })

  it('respects offset and limit when slicing polars frames', async () => {
    const lf = pl.DataFrame({ gene: ['A', 'B', 'C', 'D'], count: [1, 2, 3, 4] }).lazy()
    const polarsId = polarsStore.set(lf)
    const wrapped = wrapWithPolarsDispatch(fakeEngine())
    const json = await wrapped.toJsonPage(polarsId, 1, 2)
    expect(JSON.parse(json)).toEqual([
      { gene: 'B', count: 2 },
      { gene: 'C', count: 3 },
    ])
  })
})
