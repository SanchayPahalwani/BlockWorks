import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'
import { polarsStore } from '@blockwork/runtime'
import pl from 'nodejs-polars'

export default defineBlock({
  id: '@blockwork/polars-parquet-load',
  version: '0.1.0',
  name: 'Polars Parquet Load',
  description: 'Read a Parquet file via Polars (lazy scan)',
  inputs: {},
  outputs: { out: port.flexible('Polars LazyFrame from Parquet') },
  args: {
    filePath: input.file({ label: 'Parquet File' }),
  },
  outputSchema() {
    return { out: null } // schema is known only after scan; runtime calls engine.schema(id) later
  },
  validate(args) {
    const errors: ValidationError[] = []
    if (!args.filePath) errors.push({ arg: 'filePath', message: 'Select a Parquet file' })
    if (args.filePath && !args.filePath.endsWith('.parquet')) {
      errors.push({ arg: 'filePath', message: 'File must end in .parquet' })
    }
    return errors
  },
  async run(ctx) {
    const lf = pl.scanParquet(ctx.args.filePath)
    const id = polarsStore.set(lf)
    ctx.setOutput('out', id)
    const colCount = lf.columns.length
    ctx.log.info(`Polars scanParquet → ${colCount} columns (lazy; row count not materialized)`)
  },
})
