<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useWorkflowStore } from '../../stores/workflow'
import { useBlockManifests } from '../../composables/useBlockManifests'
import type { ColumnSchema } from '@blockwork/sdk'
import ArgRenderer from '../blocks/ArgRenderer.vue'

const props = defineProps<{
  id: string
  data: { instanceId: string; blockId: string }
  selected: boolean
}>()

const workflowStore = useWorkflowStore()
const { getManifest } = useBlockManifests()

const manifest = computed(() => getManifest(props.data.blockId))
const node = computed(() => workflowStore.nodes.find(n => n.instanceId === props.data.instanceId))
const status = computed(() => workflowStore.nodeStatuses.get(props.data.instanceId))

const availableColumns = computed<Record<string, ColumnSchema[]>>(() => {
  const result: Record<string, ColumnSchema[]> = {}
  const m = manifest.value
  if (!m) return result
  for (const input of m.inputs) {
    const conn = workflowStore.connections.find(
      c => c.to.nodeId === props.data.instanceId && c.to.port === input.name,
    )
    if (!conn) { result[input.name] = []; continue }
    const upstreamSchemas = workflowStore.outputSchemas[conn.from.nodeId]
    const schema = upstreamSchemas?.[conn.from.port]
    result[input.name] = schema?.columns ?? []
  }
  return result
})

const statusClass = computed(() => {
  if (!status.value) return 'idle'
  const s = status.value.state
  if (s === 'running') return 'running'
  if (s === 'completed') return 'completed'
  if (s === 'error' || s === 'validationError' || s === 'blocked') return 'error'
  return 'idle'
})

const errorMessage = computed(() => {
  if (!status.value) return null
  if (status.value.state === 'error') return status.value.error.message
  if (status.value.state === 'validationError') return status.value.errors.map((e: any) => e.message).join('; ')
  if (status.value.state === 'blocked') return `Blocked by ${status.value.blockedBy}`
  return null
})

const statsLabel = computed(() => {
  const s = status.value
  if (!s || s.state !== 'completed') return null
  const totalRows = Object.values(s.outputRowCounts).reduce((acc, n) => acc + n, 0)
  return `${s.durationMs}ms · ${totalRows.toLocaleString()} rows`
})

function handleArgsUpdate(values: Record<string, unknown>) {
  workflowStore.updateArgs(props.data.instanceId, values)
}

function argsAsRecord() {
  const m = manifest.value
  if (!m) return {}
  const record: Record<string, any> = {}
  for (const a of m.args) record[a.name] = a
  return record
}
</script>

<template>
  <div class="block-node" :class="{ selected }">
    <!-- Input handles (left) -->
    <Handle
      v-for="(input, idx) in manifest?.inputs ?? []"
      :key="'in-' + input.name"
      :id="input.name"
      type="target"
      :position="Position.Left"
      :style="{ top: `${50 + idx * 18}px` }"
      class="handle handle-in"
    />

    <div class="node-header">
      <span class="status-dot" :class="statusClass"></span>
      <span class="node-title">{{ manifest?.name || data.blockId }}</span>
    </div>

    <div class="node-body">
      <ArgRenderer
        v-if="manifest && node"
        :args="argsAsRecord()"
        :values="node.args"
        :available-columns="availableColumns"
        @update:values="handleArgsUpdate"
      />
    </div>

    <div v-if="errorMessage" class="node-error">{{ errorMessage }}</div>
    <div v-if="statsLabel" class="node-stats">{{ statsLabel }}</div>

    <!-- Output handles (right) -->
    <Handle
      v-for="(output, idx) in manifest?.outputs ?? []"
      :key="'out-' + output.name"
      :id="output.name"
      type="source"
      :position="Position.Right"
      :style="{ top: `${50 + idx * 18}px` }"
      class="handle handle-out"
    />
  </div>
</template>

<style scoped>
.block-node {
  width: var(--node-width);
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-size: 12px;
  color: var(--text-primary);
  overflow: hidden;
}
.block-node.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.node-header {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 10px;
  background: var(--bg-tertiary);
  border-bottom: 1px solid var(--border);
}
.status-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--text-muted);
  flex-shrink: 0;
}
.status-dot.running { background: var(--accent); animation: pulse 1.2s ease-in-out infinite; }
.status-dot.completed { background: var(--accent-success); }
.status-dot.error { background: var(--accent-danger); }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
.node-title { font-weight: 500; color: var(--text-primary); }
.node-body { padding: 8px 10px; }
.node-error {
  padding: 6px 10px; font-size: 10px;
  background: rgba(233, 69, 96, 0.12); color: var(--accent-danger);
  border-top: 1px solid var(--border);
}
.node-stats {
  padding: 4px 10px;
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: 10px;
  color: var(--accent-success);
  background: rgba(154, 230, 180, 0.06);
  border-top: 1px solid var(--border);
  text-align: right;
  letter-spacing: 0.02em;
}
.handle {
  width: 8px !important; height: 8px !important;
  background: var(--bg-tertiary) !important;
  border: 1px solid var(--border-light) !important;
}
.handle:hover { background: var(--accent) !important; border-color: var(--accent) !important; }
</style>
