import pl from 'nodejs-polars'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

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

const TISSUES = ['blood', 'tumor', 'normal', 'liver', 'lung', 'kidney', 'brain'] as const
const CONDITIONS = ['healthy', 'disease', 'treated', 'control'] as const
const GENES = Array.from({ length: 1000 }, (_, i) => `GENE_${String(i + 1).padStart(4, '0')}`)

interface Args { rows: number; seed: number; out: string }

function parseArgs(argv: string[]): Args {
  const get = (flag: string, fallback: string) => {
    const i = argv.indexOf(flag)
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback
  }
  return {
    rows: Number(get('--rows', '100000')),
    seed: Number(get('--seed', '42')),
    out: get('--out', ''),
  }
}

function generate(rows: number, seed: number): pl.DataFrame {
  const rand = mulberry32(seed)
  const numCells = Math.max(100, Math.floor(rows / 1000))
  const numSamples = Math.max(10, Math.floor(numCells / 100))

  const cell_id = new Array<string>(rows)
  const gene = new Array<string>(rows)
  const count = new Array<number>(rows)
  const sample = new Array<string>(rows)
  const tissue = new Array<string>(rows)
  const condition = new Array<string>(rows)

  const sampleTissue = new Map<string, string>()
  const sampleCondition = new Map<string, string>()
  for (let s = 0; s < numSamples; s++) {
    const sid = `S${String(s + 1).padStart(5, '0')}`
    sampleTissue.set(sid, TISSUES[Math.floor(rand() * TISSUES.length)])
    sampleCondition.set(sid, CONDITIONS[Math.floor(rand() * CONDITIONS.length)])
  }

  for (let i = 0; i < rows; i++) {
    const cellIdx = Math.floor(rand() * numCells)
    const sampleIdx = Math.floor(cellIdx / 100) % numSamples
    const sid = `S${String(sampleIdx + 1).padStart(5, '0')}`
    cell_id[i] = `C${String(cellIdx + 1).padStart(7, '0')}`
    gene[i] = GENES[Math.floor(rand() * GENES.length)]
    const r = rand()
    count[i] = r < 0.7 ? Math.floor(rand() * 5) : r < 0.95 ? Math.floor(rand() * 50) : Math.floor(rand() * 500)
    sample[i] = sid
    tissue[i] = sampleTissue.get(sid)!
    condition[i] = sampleCondition.get(sid)!
  }

  return pl.DataFrame({ cell_id, gene, count, sample, tissue, condition })
}

const __dirname = dirname(fileURLToPath(import.meta.url))
const args = parseArgs(process.argv.slice(2))
const sizeTag = args.rows >= 1_000_000 ? `${args.rows / 1_000_000}m` : `${args.rows / 1_000}k`
const outPath = args.out || join(__dirname, '..', 'fixtures', `cell-expression-${sizeTag}.parquet`)
mkdirSync(dirname(outPath), { recursive: true })

const t0 = Date.now()
const df = generate(args.rows, args.seed)
const tGen = Date.now() - t0

const t1 = Date.now()
df.writeParquet(outPath)
const tWrite = Date.now() - t1

console.log(`Generated ${df.height} rows × ${df.width} columns`)
console.log(`Generation: ${tGen} ms · Parquet write: ${tWrite} ms`)
console.log(`Wrote ${outPath}`)
