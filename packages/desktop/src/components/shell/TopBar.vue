<script setup lang="ts">
const emit = defineEmits<{
  save: []
  open: []
}>()
</script>

<template>
  <div class="topbar">
    <div class="logo">
      <span class="logo-icon">◈</span>
      <span class="logo-text">BlockWorks</span>
    </div>
    <div class="actions">
      <button class="action-btn" @click="emit('open')">Open</button>
      <button class="action-btn" @click="emit('save')">Save</button>
    </div>
  </div>
</template>

<style scoped>
.topbar {
  display: flex; align-items: center; justify-content: space-between;
  height: 100%; padding: 0 12px;
  background: var(--bg-secondary);
  -webkit-app-region: drag;
}
.logo { display: flex; align-items: center; gap: 6px; padding-left: 68px; }
.logo-icon { color: var(--accent); font-size: 14px; }
.logo-text { font-weight: 600; font-size: 13px; color: var(--text-primary); letter-spacing: 0.02em; }
.actions { display: flex; gap: 6px; -webkit-app-region: no-drag; }
.action-btn {
  background: transparent; color: var(--text-secondary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 2px 10px; font-size: 11px; cursor: pointer;
  transition: border-color 0.15s, color 0.15s;
}
.action-btn:hover { border-color: var(--accent); color: var(--text-primary); }
</style>
