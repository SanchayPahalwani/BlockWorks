import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError, ColumnSchema } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/statistics',
  version: '0.1.0',
  name: 'Statistics',
  description: 'Aggregate data with group-by and summary functions',
  inputs: { data: port.flexible('Input data') },
  outputs: { stats: port.flexible('Aggregated data') },
  args: {
    groupBy: input.columnSelect('data', { label: 'Group By' }),
    column: input.columnSelect('data', { label: 'Aggregate Column' }),
    function: input.enum(['Sum', 'Mean', 'Min', 'Max', 'Count'] as const, { label: 'Function', default: 'Sum' }),
  },
  outputSchema(inputs, args) {
    if (!inputs.data) return { stats: null }
    const func = ((args.function as string) || 'Sum').toLowerCase()
    const columns: ColumnSchema[] = []
    const groupCol = inputs.data.columns.find(c => c.name === args.groupBy)
    if (groupCol) columns.push({ name: groupCol.name, dtype: 'String' })
    columns.push({ name: `${func}_${args.column || 'value'}`, dtype: 'Float64' })
    return { stats: { columns, rowCount: 0 } }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.data) errors.push({ message: 'Connect input data' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    if (!args.function) errors.push({ arg: 'function', message: 'Select a function' })
    return errors
  },
  async run(ctx) {
    const input = ctx.getInput('data')
    if (!input) return
    const groupBy = ctx.args.groupBy ? [ctx.args.groupBy] : []
    const ops = [{ column: ctx.args.column, func: ctx.args.function as string }]
    const frameId = await ctx.engine.aggregate(input.frameId, groupBy, JSON.stringify(ops))
    ctx.setOutput('stats', frameId)
  },
})
