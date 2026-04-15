import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { Engine } from '../index.js'

const SALES_CSV = join(__dirname, 'fixtures', 'sales.csv')

describe('Engine', () => {
  it('loads CSV and returns frame id', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    expect(frameId).toMatch(/^frame_\d+$/)
  })

  it('returns correct schema', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    const schema = engine.schema(frameId)
    expect(schema.rowCount).toBe(10)
    expect(schema.columns).toHaveLength(5)
    expect(schema.columns.map((c: any) => c.name)).toEqual([
      'date', 'product', 'region', 'quantity', 'price',
    ])
    expect(schema.columns.find((c: any) => c.name === 'quantity').dtype).toBe('Int64')
    expect(schema.columns.find((c: any) => c.name === 'price').dtype).toBe('Float64')
  })

  it('filters rows', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    const filteredId = engine.filter(frameId, 'quantity', 'gt', '100')
    const count = engine.rowCount(filteredId)
    expect(count).toBeLessThan(10)
    expect(count).toBeGreaterThan(0)
  })

  it('aggregates with group by', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    const opsJson = JSON.stringify([{ column: 'price', func: 'Sum' }])
    const aggId = engine.aggregate(frameId, ['product'], opsJson)
    const schema = engine.schema(aggId)
    expect(schema.columns.map((c: any) => c.name)).toContain('product')
    expect(schema.columns.map((c: any) => c.name)).toContain('sum_price')
    expect(schema.rowCount).toBe(3) // Widget, Gadget, Doohickey
  })

  it('sorts by column', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    const sortedId = engine.sort(frameId, 'price', true)
    const page = JSON.parse(engine.toJsonPage(sortedId, 0, 3))
    expect(page[0].price).toBeLessThanOrEqual(page[1].price)
    expect(page[1].price).toBeLessThanOrEqual(page[2].price)
  })

  it('paginates results', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    const page1 = JSON.parse(engine.toJsonPage(frameId, 0, 5))
    const page2 = JSON.parse(engine.toJsonPage(frameId, 5, 5))
    expect(page1).toHaveLength(5)
    expect(page2).toHaveLength(5)
  })

  it('drops frame', () => {
    const engine = new Engine()
    const frameId = engine.loadCsv(SALES_CSV)
    engine.dropFrame(frameId)
    expect(() => engine.schema(frameId)).toThrow()
  })
})
