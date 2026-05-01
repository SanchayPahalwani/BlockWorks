import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/sort',
  version: '0.1.0',
  name: 'Sort',
  description: 'Sort rows by a column',
  inputs: { data: port.flexible('Input data') },
  outputs: { sorted: port.flexible('Sorted rows') },
  args: {
    column: input.columnSelect('data', { label: 'Column' }),
    ascending: input.boolean({ label: 'Ascending', default: true }),
  },
  outputSchema(inputs) {
    if (!inputs.data) return { sorted: null }
    return { sorted: inputs.data }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.data) errors.push({ message: 'Connect input data' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    return errors
  },
  async run(ctx) {
    const input = ctx.getInput('data')
    if (!input) return
    const frameId = await ctx.engine.sort(input.frameId, ctx.args.column, ctx.args.ascending ?? true)
    ctx.setOutput('sorted', frameId)
  },
})
