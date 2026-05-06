import { describe, it, expect, beforeEach, vi } from 'vitest'
import { tmpdir } from 'node:os'
import pl from 'nodejs-polars'
import { polarsStore } from '@blockwork/runtime'
import block from '../index.js'

describe('polars-aggregate block', () => {
  beforeEach(() => polarsStore.clear())

  it('groupBy + mean, materializes to engine via engine.loadCsv', async () => {
    const lf = pl.DataFrame({
      gene: ['A', 'A', 'B', 'B', 'B'],
      count: [10, 20, 1, 2, 3],
      tissue: ['t', 't', 't', 't', 't'],
    }).lazy()
    const inputId = polarsStore.set(lf)

    let csvPathSeen = ''
    const fakeEngine = {
      loadCsv: vi.fn(async (path: string) => { csvPathSeen = path; return 'engine-frame-99' }),
      schema: vi.fn(),
      filter: vi.fn(), aggregate: vi.fn(), sort: vi.fn(),
      toJsonPage: vi.fn(), getColumnData: vi.fn(), columnNames: vi.fn(),
      rowCount: vi.fn(), dropFrame: vi.fn(),
    }

    const setOutput = vi.fn()
    const ctx = {
      args: { groupBy: 'gene', column: 'count', function: 'Mean' },
      getInput: () => ({ frameId: inputId, columns: [], rowCount: 0 }),
      setOutput,
      inputSchemas: {},
      engine: fakeEngine as never,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    }
    const model = block.factory()
    await model.run(ctx)

    expect(setOutput).toHaveBeenCalledWith('out', 'engine-frame-99')
    expect(fakeEngine.loadCsv).toHaveBeenCalledTimes(1)
    expect(csvPathSeen.startsWith(tmpdir())).toBe(true)
    expect(csvPathSeen.endsWith('.csv')).toBe(true)
    // The CSV file is created during run(); it may be deleted after loadCsv — both are OK
  })
})
