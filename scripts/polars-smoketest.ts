import pl from 'nodejs-polars'

async function main(): Promise<void> {
  const df = pl.DataFrame({
    gene: ['ACTB', 'GAPDH', 'TP53', 'ACTB', 'GAPDH'],
    count: [12, 8, 3, 14, 9],
  })

  const grouped = await df
    .lazy()
    .groupBy('gene')
    .agg(pl.col('count').mean().alias('mean_count'))
    .sort('mean_count', true)
    .collect()

  console.log(grouped.toString())

  if (grouped.height !== 3) {
    console.error(`expected 3 rows, got ${grouped.height}`)
    process.exit(1)
  }

  console.log('smoketest OK')
}

main().catch((err) => { console.error(err); process.exit(1) })
