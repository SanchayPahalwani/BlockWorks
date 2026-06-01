<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useWorkflowSync } from './composables/useWorkflowSync'
import { useWorkflowStore } from './stores/workflow'
import TopBar from './components/shell/TopBar.vue'
import BlockPalette from './components/shell/BlockPalette.vue'
import OutputPanel from './components/shell/OutputPanel.vue'
import BlockCanvas from './components/canvas/BlockCanvas.vue'
import AIBlockGenerator from './components/ai/AIBlockGenerator.vue'

useWorkflowSync()
const workflowStore = useWorkflowStore()

const aiModalOpen = ref(false)

function handleOpenAIGenerator() { aiModalOpen.value = true }
function handleSave() { workflowStore.saveWorkflow() }
function handleOpen() { workflowStore.loadWorkflow() }

function onKeyDown(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey
  if (!mod) return
  if (e.key === 's') {
    e.preventDefault()
    handleSave()
  } else if (e.key === 'o') {
    e.preventDefault()
    handleOpen()
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onUnmounted(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <BlockPalette @open-ai-generator="handleOpenAIGenerator" />
    </aside>
    <header class="topbar">
      <TopBar @save="handleSave" @open="handleOpen" />
    </header>
    <main class="canvas">
      <BlockCanvas />
    </main>
    <section class="output">
      <OutputPanel />
    </section>
    <AIBlockGenerator v-model:open="aiModalOpen" />
  </div>
</template>

<style scoped>
.app-shell {
  display: grid;
  grid-template-columns: 220px 1fr;
  grid-template-rows: 32px 1fr 240px;
  height: 100vh;
  overflow: hidden;
}
.sidebar {
  grid-column: 1; grid-row: 2 / 4;
  border-right: 1px solid var(--border);
  padding: 12px;
  background: var(--bg-secondary);
  overflow: hidden;
}
.topbar { grid-column: 1 / 3; grid-row: 1; border-bottom: 1px solid var(--border); }
.canvas { grid-column: 2; grid-row: 2; overflow: hidden; background: var(--bg-primary); }
.canvas-placeholder { display: flex; align-items: center; justify-content: center; height: 100%; color: var(--text-muted); font-size: 12px; }
.output { grid-column: 2; grid-row: 3; border-top: 1px solid var(--border); overflow: hidden; }
</style>
