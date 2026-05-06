import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'
import { polarsStore, isPolarsId } from '@blockwork/runtime'
import pl from 'nodejs-polars'

const OPERATORS = ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'in'] as const

export default defineBlock({
  id: '@blockwork/polars-filter',
  version: '0.1.0',
  name: 'Polars Filter',
  description: 'Filter Polars rows by a column predicate (lazy)',
  inputs: { in: port.flexible('Polars LazyFrame') },
  outputs: { out: port.flexible('Filtered Polars LazyFrame') },
  args: {
    column: input.columnSelect('in', { label: 'Column' }),
    operator: input.enum(OPERATORS, { label: 'Operator', default: 'eq' }),
    value: input.string({ label: 'Value (use commas for `in`)' }),
  },
  outputSchema(inputs) {
    if (!inputs.in) return { out: null }
    return { out: { columns: inputs.in.columns, rowCount: 0 } }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.in) errors.push({ message: 'Connect an input' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    if (args.value === undefined || args.value === null) errors.push({ arg: 'value', message: 'Enter a value' })
    return errors
  },
  async run(ctx) {
    const upstream = ctx.getInput('in')
    if (!upstream || !isPolarsId(upstream.frameId)) return
    const lf = polarsStore.get(upstream.frameId)
    if (!lf) throw new Error(`polars-filter: upstream frame ${upstream.frameId} not in store`)

    const col = pl.col(ctx.args.column)
    const v = ctx.args.value
    let expr: pl.Expr
    switch (ctx.args.operator) {
      case 'eq':       expr = col.eq(pl.lit(v)); break
      case 'neq':      expr = col.neq(pl.lit(v)); break
      case 'gt':       expr = col.gt(pl.lit(Number(v))); break
      case 'lt':       expr = col.lt(pl.lit(Number(v))); break
      case 'gte':      expr = col.gtEq(pl.lit(Number(v))); break
      case 'lte':      expr = col.ltEq(pl.lit(Number(v))); break
      case 'contains': expr = col.cast(pl.Utf8).str.contains(String(v), true); break
      case 'in':       expr = col.isIn(String(v).split(',').map((s) => s.trim())); break
      default:         throw new Error(`Unsupported operator: ${ctx.args.operator}`)
    }

    const filtered = lf.filter(expr)
    const outId = polarsStore.set(filtered)
    ctx.setOutput('out', outId)
    ctx.log.info(`Polars filter (lazy): ${ctx.args.column} ${ctx.args.operator} ${v}`)
  },
})
