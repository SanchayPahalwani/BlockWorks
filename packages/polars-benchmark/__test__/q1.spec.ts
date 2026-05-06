import { describe, it, expect } from 'vitest'
import pl from 'nodejs-polars'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { q1HighlyVariable } from '../src/queries/q1-highly-variable.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const PARQUET = join(__dirname, '..', '..', '..', 'fixtures', 'cell-expression-100k.parquet')

describe('Q1 — highly variable genes per tissue', () => {
  it('returns top-100 (or fewer) genes by std count for the chosen tissue', async () => {
    const df = await q1HighlyVariable(pl.scanParquet(PARQUET), 'tumor', 100)
    expect(df.columns.length).toBeGreaterThanOrEqual(2)
    expect(df.height).toBeGreaterThan(0)
    expect(df.height).toBeLessThanOrEqual(100)
    const colNames = df.columns
    expect(colNames).toContain('gene')
  })
})
