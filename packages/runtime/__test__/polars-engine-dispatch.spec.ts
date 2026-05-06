import { describe, it, expect, beforeEach } from 'vitest'
import pl from 'nodejs-polars'
import type { EngineAPI } from '@blockwork/sdk'
import { polarsStore } from '../src/polars-store.js'
import { wrapWithPolarsDispatch } from '../src/engine-polars-dispatch.js'

interface FakeEngine extends EngineAPI {
  _dropped: string[]
}

function fakeEngine(): FakeEngine {
  const dropped: string[] = []
  return {
    async loadCsv() { return 'engine-1' },
    async schema() { return { columns: [{ name: 'x', dtype: 'Int64' }], rowCount: 5 } },
    async filter() { return 'engine-2' },
    async aggregate() { return 'engine-3' },
    async sort() { return 'engine-4' },
    async toJsonPage() { return '[]' },
    async getColumnData() { return [] },
    async columnNames() { return ['x'] },
    async rowCount() { return 5 },
    async dropFrame(id) { dropped.push(id) },
    _dropped: dropped,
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
    expect(schema.rowCount).toBe(0)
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
})
