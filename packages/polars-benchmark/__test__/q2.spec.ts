import { describe, it, expect } from 'vitest'
import pl from 'nodejs-polars'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { q2DifferentialExpression } from '../src/queries/q2-differential-expression.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const PARQUET = join(__dirname, '..', '..', '..', 'fixtures', 'cell-expression-100k.parquet')

describe('Q2 — differential expression', () => {
  it('returns gene-level mean per condition with a log2 ratio', async () => {
    const df = await q2DifferentialExpression(pl.scanParquet(PARQUET), 'disease', 'control')
    expect(df.height).toBeGreaterThan(0)
    expect(df.columns).toContain('gene')
    expect(df.columns).toContain('log2_ratio')
  })
})
