import pl from 'nodejs-polars'
import { randomUUID } from 'node:crypto'
import type { ColumnSchema, FrameSchema } from '@blockwork/sdk'

const PREFIX = 'polars:'

export function isPolarsId(id: string): boolean {
  return typeof id === 'string' && id.startsWith(PREFIX)
}

interface PolarsStore {
  set(lf: pl.LazyDataFrame): string
  get(id: string): pl.LazyDataFrame | null
  schema(id: string): Promise<FrameSchema>
  toJsonPage(id: string, offset: number, limit: number): Promise<string>
  drop(id: string): void
  clear(): void
}

function polarsDtypeToColumnDtype(dt: string): ColumnSchema['dtype'] {
  if (dt.includes('Bool')) return 'Bool'
  if (dt.includes('Int')) return 'Int64'
  if (dt.includes('Float')) return 'Float64'
  return 'String'
}

/**
 * Backing Map lives on `globalThis` so that the src and dist copies of this
 * module — both loaded in the same Node process during workspace tests —
 * share state. Without this, a polars block compiled into `@blockwork/runtime`
 * dist would write to a different Map than the test's src-side wrapper reads.
 */
const GLOBAL_KEY = '__BLOCKWORK_POLARS_STORE_MAP__'
type GlobalWithStore = typeof globalThis & {
  [GLOBAL_KEY]?: Map<string, pl.LazyDataFrame>
}
function sharedMap(): Map<string, pl.LazyDataFrame> {
  const g = globalThis as GlobalWithStore
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new Map()
  return g[GLOBAL_KEY]
}

function makeStore(): PolarsStore {
  const map = sharedMap()

  return {
    set(lf) {
      const id = `${PREFIX}${randomUUID()}`
      map.set(id, lf)
      return id
    },
    get(id) {
      return map.get(id) ?? null
    },
    async schema(id) {
      const lf = map.get(id)
      if (!lf) throw new Error(`PolarsStore: no frame with id ${id}`)
      const probe = lf.fetchSync(0)
      const names: string[] = probe.columns
      const dtypes: string[] = probe.dtypes.map((d: unknown) => String(d))
      const columns: ColumnSchema[] = names.map((name: string, i: number) => ({
        name,
        dtype: polarsDtypeToColumnDtype(dtypes[i]),
      }))
      // Count-only collect: polars evaluates the plan but doesn't materialize
      // cell values — cheap on parquet metadata, predicate-only on filters.
      const countDf = await lf.select(pl.len().alias('rc')).collect()
      const rowCount = Number(countDf.getColumn('rc').get(0))
      return { columns, rowCount }
    },
    async toJsonPage(id, offset, limit) {
      const lf = map.get(id)
      if (!lf) throw new Error(`PolarsStore: no frame with id ${id}`)
      const df = await lf.slice(offset, limit).collect()
      return JSON.stringify(df.toRecords())
    },
    drop(id) {
      map.delete(id)
    },
    clear() {
      map.clear()
    },
  }
}

export const polarsStore = makeStore()
