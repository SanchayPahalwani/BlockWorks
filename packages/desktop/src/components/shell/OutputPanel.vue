<script setup lang="ts">
import { computed, watch } from 'vue'
import { useWorkflowStore } from '../../stores/workflow'
import { useEngineStore } from '../../stores/engine'

const workflowStore = useWorkflowStore()
const engineStore = useEngineStore()

const selectedNodeId = computed(() => workflowStore.selectedNodeId)
const status = computed(() => {
  const nid = selectedNodeId.value
  return nid ? workflowStore.nodeStatuses.get(nid) : undefined
})

// Watch selection changes → if selected node is completed, fetch its output page
watch(selectedNodeId, (newId) => {
  if (!newId) { engineStore.clear(); return }
  const s = workflowStore.nodeStatuses.get(newId)
  if (s && s.state === 'completed') {
    const firstFrameId = Object.values(s.outputFrameIds)[0]
    if (firstFrameId) engineStore.fetchOutputPage(firstFrameId, 0, 100)
    else engineStore.clear()
  } else {
    engineStore.clear()
  }
}, { immediate: true })

function nextPage() {
  if (!engineStore.currentFrameId) return
  const nextOffset = engineStore.offset + engineStore.limit
  if (nextOffset >= engineStore.totalRows) return
  engineStore.fetchOutputPage(engineStore.currentFrameId, nextOffset, engineStore.limit)
}
function prevPage() {
  if (!engineStore.currentFrameId) return
  const prevOffset = Math.max(0, engineStore.offset - engineStore.limit)
  engineStore.fetchOutputPage(engineStore.currentFrameId, prevOffset, engineStore.limit)
}

const pageEnd = computed(() => Math.min(engineStore.offset + engineStore.rows.length, engineStore.totalRows))

function formatCell(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number' && !Number.isInteger(v)) return v.toFixed(4)
  return String(v)
}
</script>

<template>
  <div class="output-panel">
    <div class="output-header">
      <div class="output-title">Output</div>
      <div v-if="engineStore.currentFrameId" class="output-pagination">
        <button class="page-btn" :disabled="engineStore.offset === 0" @click="prevPage">‹</button>
        <span class="page-info">
          {{ engineStore.offset + 1 }}–{{ pageEnd }} of {{ engineStore.totalRows }}
        </span>
        <button
          class="page-btn"
          :disabled="engineStore.offset + engineStore.rows.length >= engineStore.totalRows"
          @click="nextPage"
        >›</button>
      </div>
    </div>

    <div class="output-body">
      <div v-if="!selectedNodeId" class="empty-msg">Select a node to view its output</div>
      <div v-else-if="!status || status.state === 'idle'" class="empty-msg">Node has not run yet</div>
      <div v-else-if="status.state === 'running'" class="empty-msg">Running…</div>
      <div v-else-if="status.state === 'error'" class="error-msg">
        Error: {{ status.error.message }}
      </div>
      <div v-else-if="status.state === 'validationError'" class="error-msg">
        Validation: {{ status.errors.map(e => e.message).join(', ') }}
      </div>
      <div v-else-if="status.state === 'blocked'" class="empty-msg">
        Blocked by upstream: {{ status.blockedBy }}
      </div>
      <div v-else-if="engineStore.loading" class="empty-msg">Loading output…</div>
      <div v-else-if="engineStore.error" class="error-msg">{{ engineStore.error }}</div>
      <div v-else-if="engineStore.rows.length === 0" class="empty-msg">No data</div>
      <table v-else class="data-table">
        <thead>
          <tr>
            <th v-for="col in engineStore.columns" :key="col.name">
              <span class="col-name">{{ col.name }}</span>
              <span class="col-dtype">{{ col.dtype }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in engineStore.rows" :key="i">
            <td v-for="col in engineStore.columns" :key="col.name">
              {{ formatCell((row as any)[col.name]) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.output-panel { display: flex; flex-direction: column; height: 100%; overflow: hidden; background: var(--bg-primary); }
.output-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 12px; border-bottom: 1px solid var(--border);
  background: var(--bg-secondary);
}
.output-title {
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em;
  color: var(--text-muted);
}
.output-pagination { display: flex; align-items: center; gap: 8px; }
.page-btn {
  background: var(--bg-tertiary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 2px 8px; cursor: pointer; font-size: 12px;
}
.page-btn:disabled { opacity: 0.4; cursor: default; }
.page-info { font-size: 11px; color: var(--text-secondary); font-family: var(--font-mono); }
.output-body { flex: 1; overflow: auto; }
.empty-msg, .error-msg { padding: 24px; color: var(--text-secondary); font-size: 12px; text-align: center; }
.error-msg { color: var(--accent-danger); }
.data-table { width: 100%; border-collapse: collapse; font-family: var(--font-mono); font-size: 11px; }
.data-table th {
  text-align: left; padding: 6px 10px;
  background: var(--bg-secondary); border-bottom: 1px solid var(--border);
  position: sticky; top: 0;
}
.col-name { color: var(--text-primary); font-weight: 500; margin-right: 6px; }
.col-dtype {
  font-size: 9px; text-transform: uppercase;
  color: var(--text-muted); background: var(--bg-tertiary);
  padding: 1px 4px; border-radius: 2px;
}
.data-table td { padding: 4px 10px; border-bottom: 1px solid var(--border); color: var(--text-primary); }
.data-table tr:hover td { background: var(--bg-secondary); }
</style>
