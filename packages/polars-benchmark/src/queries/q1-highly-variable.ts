import pl from 'nodejs-polars'

/**
 * Q1: Highly variable genes within a chosen tissue.
 * Lazy plan: filter(tissue) → groupBy(gene) → std(count) → sort desc → limit(N).
 * Polars optimizer pushes the tissue filter into the Parquet scan.
 */
export async function q1HighlyVariable(
  lf: pl.LazyDataFrame,
  tissue: string,
  topN: number,
): Promise<pl.DataFrame> {
  return await lf
    .filter(pl.col('tissue').eq(pl.lit(tissue)))
    .groupBy('gene')
    .agg(pl.col('count').std().alias('std_count'))
    .sort('std_count', true)
    .limit(topN)
    .collect()
}
