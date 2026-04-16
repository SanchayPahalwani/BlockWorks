<script setup lang="ts">
import { useWorkflowStore } from '../../stores/workflow'
import { useBlockManifests } from '../../composables/useBlockManifests'

const workflowStore = useWorkflowStore()
const { listManifests } = useBlockManifests()

const emit = defineEmits<{ 'open-ai-generator': [] }>()

function handleAdd(blockId: string) {
  const count = workflowStore.nodes.length
  workflowStore.addNode(blockId, { x: 100 + count * 30, y: 100 + count * 30 })
}
</script>

<template>
  <div class="palette">
    <button class="ai-btn" @click="emit('open-ai-generator')">
      <span class="ai-icon">✨</span>
      Generate Block
    </button>
    <div class="palette-heading">Blocks</div>
    <div class="palette-list">
      <div
        v-for="manifest in listManifests()"
        :key="manifest.id"
        class="palette-item"
        @click="handleAdd(manifest.id)"
      >
        <div class="item-name">{{ manifest.name }}</div>
        <div class="item-description">{{ manifest.description }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.palette { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.ai-btn {
  display: flex; align-items: center; gap: 6px;
  background: var(--accent); color: white;
  border: none; border-radius: var(--radius-sm);
  padding: 8px 10px; cursor: pointer;
  font-weight: 500; margin-bottom: 12px;
  transition: background 0.15s;
}
.ai-btn:hover { background: var(--accent-hover); }
.ai-icon { font-size: 14px; }
.palette-heading {
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em;
  color: var(--text-muted); margin-bottom: 8px;
}
.palette-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.palette-item {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 8px 10px; cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.palette-item:hover { border-color: var(--accent); background: var(--bg-tertiary); }
.item-name { font-weight: 500; font-size: 12px; color: var(--text-primary); }
.item-description { font-size: 11px; color: var(--text-secondary); margin-top: 2px; line-height: 1.3; }
</style>
