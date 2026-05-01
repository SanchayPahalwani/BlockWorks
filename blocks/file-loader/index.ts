import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/file-loader',
  version: '0.1.0',
  name: 'File Loader',
  description: 'Load a CSV file into the pipeline',
  inputs: {},
  outputs: { data: port.flexible('Loaded data') },
  args: {
    filePath: input.file({ label: 'CSV File' }),
    maxRows: input.number({ label: 'Max Rows', min: 1, max: 10000000 }),
  },
  outputSchema() {
    return { data: null }
  },
  validate(args) {
    const errors: ValidationError[] = []
    if (!args.filePath) errors.push({ arg: 'filePath', message: 'Select a CSV file' })
    return errors
  },
  async run(ctx) {
    const frameId = await ctx.engine.loadCsv(ctx.args.filePath, ctx.args.maxRows || undefined)
    ctx.setOutput('data', frameId)
    const schema = await ctx.engine.schema(frameId)
    ctx.log.info(`Loaded ${schema.rowCount} rows, ${schema.columns.length} columns`)
  },
})
