import { describe, it, expect } from 'vitest'
import pl from 'nodejs-polars'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { q3TopGenesPerCell } from '../src/queries/q3-top-genes-per-cell.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const PARQUET = join(__dirname, '..', '..', '..', 'fixtures', 'cell-expression-100k.parquet')

describe('Q3 — top genes per cell', () => {
  it('returns at most topN rows per cell_id', async () => {
    const topN = 5
    const df = await q3TopGenesPerCell(pl.scanParquet(PARQUET), topN)
    expect(df.height).toBeGreaterThan(0)
    const grouped = await df
      .lazy()
      .groupBy('cell_id')
      .agg([pl.col('gene').count().alias('n')])
      .collect()
    const maxN = grouped.getColumn('n').max()
    expect(Number(maxN)).toBeLessThanOrEqual(topN)
  })
})
