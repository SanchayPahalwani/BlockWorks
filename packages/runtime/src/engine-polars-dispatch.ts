import type { EngineAPI } from '@blockwork/sdk'
import { polarsStore, isPolarsId } from './polars-store.js'

/**
 * Routes frame IDs prefixed `polars:` to the sidecar PolarsStore; plain IDs
 * pass through to the underlying engine. Only schema() and dropFrame() are
 * dispatched — Polars blocks call into nodejs-polars directly inside their
 * run(), and the polars-aggregate boundary block always materializes back to
 * an engine frame before setOutput, so non-Polars blocks never see polars:* IDs.
 */
export function wrapWithPolarsDispatch(inner: EngineAPI): EngineAPI {
  return {
    loadCsv: (path, maxRows) => inner.loadCsv(path, maxRows),
    filter: (id, c, op, v) => inner.filter(id, c, op, v),
    aggregate: (id, g, ops) => inner.aggregate(id, g, ops),
    sort: (id, c, asc) => inner.sort(id, c, asc),
    toJsonPage: (id, off, lim) => inner.toJsonPage(id, off, lim),
    getColumnData: (id, col) => inner.getColumnData(id, col),
    columnNames: (id) => inner.columnNames(id),
    rowCount: (id) => inner.rowCount(id),

    async schema(id) {
      if (isPolarsId(id)) return polarsStore.schema(id)
      return inner.schema(id)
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
