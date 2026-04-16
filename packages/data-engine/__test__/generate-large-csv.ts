import { writeFileSync } from 'node:fs'

/**
 * Deterministic pseudo-random number generator (mulberry32). Seed makes the
 * fixture byte-stable across runs — useful if a benchmark regression needs
 * to be reproduced.
 */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let x = t
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

const PRODUCTS = ['Widget', 'Gadget', 'Doohickey', 'Thingamajig', 'Gizmo']
const REGIONS = ['Europe', 'Asia', 'Americas', 'Africa', 'Oceania']

export function generateLargeCsv(path: string, rows: number, seed = 42): void {
  const rand = mulberry32(seed)
  const lines: string[] = ['date,product,region,quantity,price']

  for (let i = 0; i < rows; i++) {
    const year = 2022 + Math.floor(rand() * 3)
    const month = 1 + Math.floor(rand() * 12)
    const day = 1 + Math.floor(rand() * 28)
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const product = PRODUCTS[Math.floor(rand() * PRODUCTS.length)]
    const region = REGIONS[Math.floor(rand() * REGIONS.length)]
    const quantity = 1 + Math.floor(rand() * 1000)
    const price = (1 + rand() * 500).toFixed(2)
    lines.push(`${date},${product},${region},${quantity},${price}`)
  }

  writeFileSync(path, lines.join('\n') + '\n', 'utf-8')
}
