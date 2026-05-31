import pl from 'nodejs-polars'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { q1HighlyVariable } from './queries/q1-highly-variable.js'
import { q2DifferentialExpression } from './queries/q2-differential-expression.js'
import { q3TopGenesPerCell } from './queries/q3-top-genes-per-cell.js'
import { type QueryResult, formatRow, writeResultsJson } from './results.js'

interface Args { rows: number; runs: number; query: 'all' | 'q1' | 'q2' | 'q3' }

function parseArgs(argv: string[]): Args {
  const get = (flag: string, fallback: string) => {
    const i = argv.indexOf(flag)
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback
  }
  return {
    rows: Number(get('--rows', '50000000')),
    runs: Number(get('--runs', '5')),
    query: get('--query', 'all') as Args['query'],
  }
}

const __dirname = dirname(fileURLToPath(import.meta.url))

async function runQuery(
  name: string,
  args: Args,
  fn: () => Promise<{ df: pl.DataFrame }>,
): Promise<QueryResult> {
  const ms: number[] = []
  let peakRssMb = 0
  let resultRows = 0
  for (let i = 0; i < args.runs; i++) {
    const t0 = Date.now()
    const { df } = await fn()
    const elapsed = Date.now() - t0
    ms.push(elapsed)
    resultRows = df.height
    const rss = Math.round(process.memoryUsage().rss / 1024 / 1024)
    if (rss > peakRssMb) peakRssMb = rss
  }
  return { query: name, rows: args.rows, runs: args.runs, ms, peakRssMb, resultRows }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))

  const sizeTag = args.rows >= 1_000_000 ? `${args.rows / 1_000_000}m` : `${args.rows / 1_000}k`
  const parquet = join(__dirname, '..', '..', '..', 'fixtures', `cell-expression-${sizeTag}.parquet`)
  if (!existsSync(parquet)) {
    console.error(`Missing fixture: ${parquet}`)
    console.error(`Generate it first: pnpm gen:cells -- --rows ${args.rows} --seed 42`)
    process.exit(1)
  }

  console.log(`Benchmarking on ${parquet}`)
  console.log(`${args.rows.toLocaleString('en-US')} rows × ${args.runs} runs each\n`)

  // Sniff which conditions exist for Q2 (small fixtures may lack 'healthy')
  const conditionsSeen = (
    await pl.scanParquet(parquet).select('condition').unique().collect()
  ).getColumn('condition').toArray() as string[]
  const treatment = conditionsSeen.includes('disease') ? 'disease' : conditionsSeen[0]
  const control = conditionsSeen.includes('healthy')
    ? 'healthy'
    : conditionsSeen.includes('control')
      ? 'control'
      : conditionsSeen.find((c) => c !== treatment) ?? conditionsSeen[0]

  // Sniff which tissues exist for Q1 (prefer 'lung' if present)
  const tissuesSeen = (
    await pl.scanParquet(parquet).select('tissue').unique().collect()
  ).getColumn('tissue').toArray() as string[]
  const tissueForQ1 = tissuesSeen.includes('lung') ? 'lung' : tissuesSeen[0]

  const queries: Record<string, () => Promise<QueryResult>> = {
    q1: () =>
      runQuery(`Q1: highly-variable genes (${tissueForQ1})`, args, async () => ({
        df: await q1HighlyVariable(pl.scanParquet(parquet), tissueForQ1, 100),
      })),
    q2: () =>
      runQuery(`Q2: differential expression (${treatment} vs ${control})`, args, async () => ({
        df: await q2DifferentialExpression(pl.scanParquet(parquet), treatment, control),
      })),
    q3: () =>
      runQuery('Q3: top-5 genes per cell', args, async () => ({
        df: await q3TopGenesPerCell(pl.scanParquet(parquet), 5),
      })),
  }

  const toRun: Array<() => Promise<QueryResult>> =
    args.query === 'all'
      ? [queries.q1, queries.q2, queries.q3]
      : [queries[args.query]]

  const results: QueryResult[] = []
  for (const r of toRun) {
    const result = await r()
    console.log(formatRow(result))
    results.push(result)
  }

  const outPath = join(__dirname, '..', 'results', `${sizeTag}.json`)
  writeResultsJson(outPath, results)
  console.log(`\nResults written to ${outPath}`)
}

main().catch((err) => { console.error(err); process.exit(1) })
