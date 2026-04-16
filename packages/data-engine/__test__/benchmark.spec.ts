import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Engine } from '../index.js'
import { generateLargeCsv } from './generate-large-csv.js'

const LARGE_CSV = join(__dirname, 'fixtures', 'sales_large.csv')
const ROW_COUNT = 100_000

function bench(label: string, fn: () => void): number {
  const start = performance.now()
  fn()
  const ms = performance.now() - start
  // eslint-disable-next-line no-console
  console.log(`  ${label.padEnd(20)} ${ms.toFixed(1).padStart(8)} ms`)
  return ms
}

describe('Engine benchmark (100K rows)', () => {
  beforeAll(() => {
    if (!existsSync(LARGE_CSV)) {
      generateLargeCsv(LARGE_CSV, ROW_COUNT)
    }
    const bytes = statSync(LARGE_CSV).size
    // eslint-disable-next-line no-console
    console.log(`\nBenchmark fixture: ${(bytes / 1024 / 1024).toFixed(2)} MB, ${ROW_COUNT} rows\n`)
  })

  afterAll(() => {
    rmSync(LARGE_CSV, { force: true })
  })

  it('load_csv under 2000 ms', () => {
    const engine = new Engine()
    const ms = bench('load_csv', () => {
      const id = engine.loadCsv(LARGE_CSV)
      expect(engine.rowCount(id)).toBe(ROW_COUNT)
    })
    expect(ms).toBeLessThan(2000)
  })

  it('filter under 500 ms', () => {
    const engine = new Engine()
    const id = engine.loadCsv(LARGE_CSV)
    const ms = bench('filter gt 500', () => {
      const out = engine.filter(id, 'quantity', 'gt', '500')
      expect(engine.rowCount(out)).toBeGreaterThan(0)
      expect(engine.rowCount(out)).toBeLessThan(ROW_COUNT)
    })
    expect(ms).toBeLessThan(500)
  })

  it('aggregate under 1000 ms', () => {
    const engine = new Engine()
    const id = engine.loadCsv(LARGE_CSV)
    const opsJson = JSON.stringify([
      { column: 'price', func: 'Sum' },
      { column: 'quantity', func: 'Mean' },
    ])
    const ms = bench('aggregate sum+mean', () => {
      const out = engine.aggregate(id, ['product', 'region'], opsJson)
      expect(engine.rowCount(out)).toBeLessThan(100)
      expect(engine.rowCount(out)).toBeGreaterThan(0)
    })
    expect(ms).toBeLessThan(1000)
  })

  it('sort under 1500 ms', () => {
    const engine = new Engine()
    const id = engine.loadCsv(LARGE_CSV)
    const ms = bench('sort by price', () => {
      const out = engine.sort(id, 'price', true)
      expect(engine.rowCount(out)).toBe(ROW_COUNT)
    })
    expect(ms).toBeLessThan(1500)
  })
})
