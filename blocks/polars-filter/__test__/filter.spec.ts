import { describe, it, expect, beforeEach, vi } from 'vitest'
import pl from 'nodejs-polars'
import { polarsStore, isPolarsId } from '@blockwork/runtime'
import block from '../index.js'

describe('polars-filter block', () => {
  beforeEach(() => polarsStore.clear())

  it('filters rows by eq operator and emits a fresh polars:* frame', async () => {
    const lf = pl.DataFrame({
      gene: ['A', 'B', 'A', 'C'],
      count: [1, 2, 3, 4],
      tissue: ['tumor', 'normal', 'tumor', 'tumor'],
    }).lazy()
    const inputId = polarsStore.set(lf)

    const setOutput = vi.fn()
    const ctx = {
      args: { column: 'tissue', operator: 'eq', value: 'tumor' },
      getInput: () => ({ frameId: inputId, columns: [], rowCount: 0 }),
      setOutput,
      inputSchemas: {},
      engine: undefined as never,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    }
    const model = block.factory()
    await model.run(ctx)

    const outId = setOutput.mock.calls[0][1] as string
    expect(isPolarsId(outId)).toBe(true)
    const out = polarsStore.get(outId)!
    expect(out.collectSync().height).toBe(3)
  })
})
