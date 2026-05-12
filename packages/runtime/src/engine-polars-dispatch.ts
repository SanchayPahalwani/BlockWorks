import type { EngineAPI } from '@blockwork/sdk'
import { polarsStore, isPolarsId } from './polars-store.js'

/**
 * Routes frame IDs prefixed `polars:` to the sidecar PolarsStore; plain IDs
 * pass through to the underlying engine. schema(), dropFrame(), and toJsonPage()
 * are dispatched so the renderer's OutputPanel can preview intermediate
 * polars:* frames before polars-aggregate materializes them to engine frames.
 */
export function wrapWithPolarsDispatch(inner: EngineAPI): EngineAPI {
  return {
    loadCsv: (path, maxRows) => inner.loadCsv(path, maxRows),
    filter: (id, c, op, v) => inner.filter(id, c, op, v),
    aggregate: (id, g, ops) => inner.aggregate(id, g, ops),
    sort: (id, c, asc) => inner.sort(id, c, asc),
    getColumnData: (id, col) => inner.getColumnData(id, col),
    columnNames: (id) => inner.columnNames(id),
    rowCount: (id) => inner.rowCount(id),

    async schema(id) {
      if (isPolarsId(id)) return polarsStore.schema(id)
      return inner.schema(id)
    },

    async toJsonPage(id, off, lim) {
      if (isPolarsId(id)) return polarsStore.toJsonPage(id, off, lim)
      return inner.toJsonPage(id, off, lim)
    },

    async dropFrame(id) {
      if (isPolarsId(id)) {
        polarsStore.drop(id)
        return
      }
      return inner.dropFrame(id)
    },
  }
}
