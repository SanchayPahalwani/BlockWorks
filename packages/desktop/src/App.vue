<script setup lang="ts">
// Placeholder — composables and components added in later tasks
</script>

<template>
  <div class="app-shell">
    <div class="sidebar">Blocks</div>
    <div class="topbar">Blockwork</div>
    <div class="canvas">Canvas</div>
    <div class="output">Output</div>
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
.sidebar { grid-column: 1; grid-row: 1 / 4; border-right: 1px solid var(--border); padding: 12px; }
.topbar { grid-column: 2; grid-row: 1; border-bottom: 1px solid var(--border); display: flex; align-items: center; padding: 0 12px; }
.canvas { grid-column: 2; grid-row: 2; }
.output { grid-column: 2; grid-row: 3; border-top: 1px solid var(--border); }
</style>
