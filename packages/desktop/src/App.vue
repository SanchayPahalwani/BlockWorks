<script setup lang="ts">
import { ref } from 'vue'
import { useWorkflowSync } from './composables/useWorkflowSync'
import TopBar from './components/shell/TopBar.vue'
import BlockPalette from './components/shell/BlockPalette.vue'
import OutputPanel from './components/shell/OutputPanel.vue'
import BlockCanvas from './components/canvas/BlockCanvas.vue'
import AIBlockGenerator from './components/ai/AIBlockGenerator.vue'

useWorkflowSync()

const aiModalOpen = ref(false)

function handleOpenAIGenerator() { aiModalOpen.value = true }
function handleSave() { /* Task 8 */ }
function handleOpen() { /* Task 8 */ }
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
  grid-column: 1; grid-row: 1 / 4;
  border-right: 1px solid var(--border);
  padding: 12px;
  background: var(--bg-secondary);
  overflow: hidden;
}
.topbar { grid-column: 2; grid-row: 1; border-bottom: 1px solid var(--border); }
.canvas { grid-column: 2; grid-row: 2; overflow: hidden; background: var(--bg-primary); }
.canvas-placeholder { display: flex; align-items: center; justify-content: center; height: 100%; color: var(--text-muted); font-size: 12px; }
.output { grid-column: 2; grid-row: 3; border-top: 1px solid var(--border); overflow: hidden; }
</style>
