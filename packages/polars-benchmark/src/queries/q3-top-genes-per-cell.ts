import pl from 'nodejs-polars'

/**
 * Q3: Top-N most expressed genes per cell. Hardest of the three — uses an
 * ordinal rank within each cell partition, then filters rank <= N. Window
 * functions over many small groups (~50K cells) are not Polars's fastest
 * path; we report this honestly in the README.
 */
export async function q3TopGenesPerCell(
  lf: pl.LazyDataFrame,
  topN: number,
): Promise<pl.DataFrame> {
  return await lf
    .withColumn(
      pl
        .col('count')
        .rank({ method: 'ordinal', descending: true })
        .over('cell_id')
        .alias('rank_in_cell'),
    )
    .filter(pl.col('rank_in_cell').ltEq(pl.lit(topN)))
    .select('cell_id', 'gene', 'count', 'rank_in_cell')
    .collect()
}
