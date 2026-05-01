import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/filter-transform',
  version: '0.1.0',
  name: 'Filter',
  description: 'Filter rows based on a condition',
  inputs: { data: port.flexible('Input data') },
  outputs: { filtered: port.flexible('Filtered rows') },
  args: {
    column: input.columnSelect('data', { label: 'Column' }),
    operator: input.enum(
      ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'] as const,
      { label: 'Operator', default: 'eq' },
    ),
    value: input.string({ label: 'Value' }),
  },
  outputSchema(inputs) {
    if (!inputs.data) return { filtered: null }
    return { filtered: { columns: inputs.data.columns, rowCount: 0 } }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.data) errors.push({ message: 'Connect input data' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    if (!args.value && args.value !== '') errors.push({ arg: 'value', message: 'Enter a value' })
    return errors
  },
  async run(ctx) {
    const input = ctx.getInput('data')
    if (!input) return
    const frameId = await ctx.engine.filter(input.frameId, ctx.args.column, ctx.args.operator, String(ctx.args.value))
    ctx.setOutput('filtered', frameId)
    const count = await ctx.engine.rowCount(frameId)
    ctx.log.info(`Filtered: ${input.rowCount} → ${count} rows`)
  },
})
