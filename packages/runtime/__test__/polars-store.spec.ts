import { describe, it, expect, beforeEach } from 'vitest'
import pl from 'nodejs-polars'
import { polarsStore, isPolarsId } from '../src/polars-store.js'

describe('polarsStore', () => {
  beforeEach(() => polarsStore.clear())

  it('stores a LazyFrame and returns it by ID', () => {
    const lf = pl.DataFrame({ a: [1, 2, 3] }).lazy()
    const id = polarsStore.set(lf)
    expect(isPolarsId(id)).toBe(true)
    expect(polarsStore.get(id)).toBe(lf)
  })

  it('returns null for unknown IDs', () => {
    expect(polarsStore.get('polars:does-not-exist')).toBeNull()
  })

  it('schema returns columns with correct dtypes and the real rowCount', async () => {
    const lf = pl.DataFrame({
      gene: ['A', 'B'],
      count: [1, 2],
      ratio: [0.5, 0.7],
      flag: [true, false],
    }).lazy()
    const id = polarsStore.set(lf)
    const schema = await polarsStore.schema(id)
    expect(schema.columns.map((c) => c.name).sort()).toEqual(['count', 'flag', 'gene', 'ratio'])
    const byName = Object.fromEntries(schema.columns.map((c) => [c.name, c.dtype]))
    expect(byName.gene).toBe('String')
    expect(byName.count).toBe('Float64')
    expect(byName.ratio).toBe('Float64')
    expect(byName.flag).toBe('Bool')
    expect(schema.rowCount).toBe(2)
  })

  it('drop removes the frame', () => {
    const id = polarsStore.set(pl.DataFrame({ a: [1] }).lazy())
    polarsStore.drop(id)
    expect(polarsStore.get(id)).toBeNull()
  })

  it('isPolarsId distinguishes prefixed from plain IDs', () => {
    expect(isPolarsId('polars:abc')).toBe(true)
    expect(isPolarsId('abc')).toBe(false)
    expect(isPolarsId('frame_42')).toBe(false)
  })
})
