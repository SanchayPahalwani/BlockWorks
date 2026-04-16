import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ColumnSchema } from '@blockwork/sdk'

export const useEngineStore = defineStore('engine', () => {
  // State
  const currentFrameId = ref<string | null>(null)
  const columns = ref<ColumnSchema[]>([])
  const rows = ref<unknown[][]>([])
  const totalRows = ref<number>(0)
  const offset = ref<number>(0)
  const limit = ref<number>(100)
  const loading = ref<boolean>(false)
  const error = ref<string | null>(null)

  // Actions
  async function fetchOutputPage(
    frameId: string,
    pageOffset: number = 0,
    pageLimit: number = 100,
  ): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const schema = await window.blockwork.engine.schema(frameId)
      columns.value = [...schema.columns]
      totalRows.value = schema.rowCount

      const json = await window.blockwork.engine.toJsonPage(frameId, pageOffset, pageLimit)
      rows.value = JSON.parse(json) as unknown[][]
      offset.value = pageOffset
      limit.value = pageLimit

      currentFrameId.value = frameId
    } catch (err) {
      error.value = (err as Error).message
    } finally {
      loading.value = false
    }
  }

  function clear(): void {
    currentFrameId.value = null
    columns.value = []
    rows.value = []
    totalRows.value = 0
    offset.value = 0
    limit.value = 100
    loading.value = false
    error.value = null
  }

  return {
    currentFrameId,
    columns,
    rows,
    totalRows,
    offset,
    limit,
    loading,
    error,
    fetchOutputPage,
    clear,
  }
})
