import { describe, it, expect, vi, beforeEach } from 'vitest'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { polarsStore, isPolarsId } from '@blockwork/runtime'
import block from '../index.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const PARQUET_PATH = join(__dirname, '..', '..', '..', 'fixtures', 'cell-expression-100k.parquet')

describe('polars-parquet-load block', () => {
  beforeEach(() => polarsStore.clear())

  it('loads a Parquet file and emits a polars:* frame ID with the right schema', async () => {
    const setOutput = vi.fn()
    const ctx = {
      args: { filePath: PARQUET_PATH },
      getInput: () => null,
      setOutput,
      inputSchemas: {},
      engine: undefined as never,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    }
    const model = block.factory()
    await model.run(ctx)
    expect(setOutput).toHaveBeenCalledTimes(1)
    const [port, frameId] = setOutput.mock.calls[0]
    expect(port).toBe('out')
    expect(isPolarsId(frameId)).toBe(true)
    const schema = await polarsStore.schema(frameId)
    const cols = schema.columns.map((c) => c.name).sort()
    expect(cols).toEqual(['cell_id', 'condition', 'count', 'gene', 'sample', 'tissue'])
  })
})
