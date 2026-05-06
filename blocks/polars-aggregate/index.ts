import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'
import { polarsStore, isPolarsId } from '@blockwork/runtime'
import pl from 'nodejs-polars'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { unlinkSync } from 'node:fs'

const FUNCS = ['Sum', 'Mean', 'Min', 'Max', 'Count', 'Std', 'P50', 'P90', 'P99'] as const

function applyAgg(col: string, fn: typeof FUNCS[number]): pl.Expr {
  const c = pl.col(col)
  switch (fn) {
    case 'Sum':   return c.sum().alias(`Sum_${col}`)
    case 'Mean':  return c.mean().alias(`Mean_${col}`)
    case 'Min':   return c.min().alias(`Min_${col}`)
    case 'Max':   return c.max().alias(`Max_${col}`)
    case 'Count': return c.count().alias(`Count_${col}`)
    case 'Std':   return c.std().alias(`Std_${col}`)
    case 'P50':   return c.quantile(0.5).alias(`P50_${col}`)
    case 'P90':   return c.quantile(0.9).alias(`P90_${col}`)
    case 'P99':   return c.quantile(0.99).alias(`P99_${col}`)
  }
}

export default defineBlock({
  id: '@blockwork/polars-aggregate',
  version: '0.1.0',
  name: 'Polars Aggregate',
  description: 'Group-by + aggregation; collects the lazy chain and materializes to an engine frame',
  inputs: { in: port.flexible('Polars LazyFrame') },
  outputs: { out: port.flexible('Aggregated engine frame (materialized)') },
  args: {
    groupBy: input.columnSelect('in', { label: 'Group By' }),
    column: input.columnSelect('in', { label: 'Aggregate Column' }),
    function: input.enum(FUNCS, { label: 'Function', default: 'Mean' }),
  },
  outputSchema(inputs, args) {
    if (!inputs.in) return { out: null }
    const fn = (args.function as typeof FUNCS[number]) || 'Mean'
    const col = (args.column as string) || 'value'
    const groupCol = inputs.in.columns.find(c => c.name === args.groupBy)
    const cols = []
    if (groupCol) cols.push({ name: groupCol.name, dtype: groupCol.dtype })
    cols.push({ name: `${fn}_${col}`, dtype: 'Float64' as const })
    return { out: { columns: cols, rowCount: 0 } }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.in) errors.push({ message: 'Connect a Polars input' })
    if (!args.groupBy) errors.push({ arg: 'groupBy', message: 'Select a Group By column' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select an Aggregate column' })
    return errors
  },
  async run(ctx) {
    const upstream = ctx.getInput('in')
    if (!upstream || !isPolarsId(upstream.frameId)) return
    const lf = polarsStore.get(upstream.frameId)
    if (!lf) throw new Error(`polars-aggregate: upstream ${upstream.frameId} not in store`)

    const fn = ctx.args.function as typeof FUNCS[number]
    const aggregated = lf
      .groupBy(ctx.args.groupBy)
      .agg([applyAgg(ctx.args.column, fn)])

    const t0 = Date.now()
    const df = await aggregated.collect()
    const tCollect = Date.now() - t0

    // Materialize: write temp CSV, hand off to the engine
    const csvPath = join(tmpdir(), `polars-${randomUUID()}.csv`)
    df.writeCSV(csvPath)
    try {
      const engineFrameId = await ctx.engine.loadCsv(csvPath)
      ctx.setOutput('out', engineFrameId)
      ctx.log.info(`Polars collect: ${df.height} rows in ${tCollect} ms; materialized to engine`)
    } finally {
      try { unlinkSync(csvPath) } catch { /* best-effort cleanup */ }
    }
  },
})
