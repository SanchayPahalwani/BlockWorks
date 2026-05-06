import pl from 'nodejs-polars'

/**
 * Q2: Differential expression — mean count per (gene, condition) pivoted to
 * (gene, treatment_mean, control_mean) with a log2 ratio. Tests pivot + arithmetic.
 */
export async function q2DifferentialExpression(
  lf: pl.LazyDataFrame,
  treatment: string,
  control: string,
): Promise<pl.DataFrame> {
  // Compute per-(gene, condition) mean
  const meanByGeneCond = await lf
    .filter(pl.col('condition').isIn([treatment, control]))
    .groupBy(['gene', 'condition'])
    .agg(pl.col('count').mean().alias('mean_count'))
    .collect()

  // Pivot manually: split by condition then join on gene
  const tDf = meanByGeneCond
    .lazy()
    .filter(pl.col('condition').eq(pl.lit(treatment)))
    .select(pl.col('gene'), pl.col('mean_count').alias('treatment_mean'))

  const cDf = meanByGeneCond
    .lazy()
    .filter(pl.col('condition').eq(pl.lit(control)))
    .select(pl.col('gene'), pl.col('mean_count').alias('control_mean'))

  // log2((treatment + 1) / (control + 1)) — pseudocount avoids div-by-zero
  return await tDf
    .join(cDf, { on: 'gene', how: 'inner' })
    .withColumn(
      pl
        .col('treatment_mean')
        .add(pl.lit(1))
        .div(pl.col('control_mean').add(pl.lit(1)))
        .log(2)
        .alias('log2_ratio'),
    )
    .sort('log2_ratio', true)
    .collect()
}
