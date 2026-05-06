import type pl from 'nodejs-polars'
import { randomUUID } from 'node:crypto'
import type { ColumnSchema, FrameSchema } from '@blockwork/sdk'

const PREFIX = 'polars:'

export function isPolarsId(id: string): boolean {
  return typeof id === 'string' && id.startsWith(PREFIX)
}

interface PolarsStore {
  set(lf: pl.LazyDataFrame): string
  get(id: string): pl.LazyDataFrame | null
  schema(id: string): FrameSchema
  drop(id: string): void
  clear(): void
}

function polarsDtypeToColumnDtype(dt: string): ColumnSchema['dtype'] {
  if (dt.includes('Bool')) return 'Bool'
  if (dt.includes('Int')) return 'Int64'
  if (dt.includes('Float')) return 'Float64'
  return 'String'
}

function makeStore(): PolarsStore {
  const map = new Map<string, pl.LazyDataFrame>()

  return {
    set(lf) {
      const id = `${PREFIX}${randomUUID()}`
      map.set(id, lf)
      return id
    },
    get(id) {
      return map.get(id) ?? null
    },
    schema(id) {
      const lf = map.get(id)
      if (!lf) throw new Error(`PolarsStore: no frame with id ${id}`)
      const probe = lf.fetchSync(0)
      const names: string[] = probe.columns
      const dtypes: string[] = probe.dtypes.map((d: unknown) => String(d))
      const columns: ColumnSchema[] = names.map((name: string, i: number) => ({
        name,
        dtype: polarsDtypeToColumnDtype(dtypes[i]),
      }))
      return { columns, rowCount: 0 }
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
