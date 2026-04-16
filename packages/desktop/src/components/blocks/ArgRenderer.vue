<script setup lang="ts">
import type { ArgDef, ColumnSchema } from '@blockwork/sdk'

const props = defineProps<{
  args: Record<string, ArgDef & { name: string }>
  values: Record<string, unknown>
  availableColumns?: Record<string, ColumnSchema[]>
}>()

const emit = defineEmits<{
  'update:values': [values: Record<string, unknown>]
}>()

function setValue(name: string, val: unknown) {
  emit('update:values', { ...props.values, [name]: val })
}

async function pickFile(name: string, argDef: ArgDef) {
  if (argDef.type !== 'file') return
  const filters = argDef.filters ? argDef.filters.map(f => ({ name: f.name, extensions: [...f.extensions] })) : undefined
  const path = await window.blockwork.fs.selectFile(filters as any)
  if (path) setValue(name, path)
}

function columnsForPort(portName: string): ColumnSchema[] {
  return props.availableColumns?.[portName] ?? []
}

function formatFilePath(p: unknown): string {
  if (typeof p !== 'string' || !p) return 'Choose file…'
  const parts = p.split('/')
  return parts[parts.length - 1] || p
}

function argEntries() {
  return Object.entries(props.args) as [string, ArgDef & { name: string }][]
}
</script>

<template>
  <div class="arg-renderer">
    <div v-for="[name, def] in argEntries()" :key="name" class="arg-row">
      <label class="arg-label">{{ def.label || name }}</label>

      <input
        v-if="def.type === 'string'"
        type="text"
        class="arg-input"
        :value="(values[name] ?? '') as string"
        :placeholder="(def as any).placeholder || ''"
        @input="e => setValue(name, (e.target as HTMLInputElement).value)"
      />

      <input
        v-else-if="def.type === 'number'"
        type="number"
        class="arg-input"
        :value="values[name] as number | undefined"
        :min="(def as any).min"
        :max="(def as any).max"
        :step="(def as any).step"
        @input="e => {
          const v = (e.target as HTMLInputElement).value
          setValue(name, v === '' ? undefined : Number(v))
        }"
      />

      <label v-else-if="def.type === 'boolean'" class="arg-check-wrap">
        <input
          type="checkbox"
          :checked="Boolean(values[name])"
          @change="e => setValue(name, (e.target as HTMLInputElement).checked)"
        />
      </label>

      <select
        v-else-if="def.type === 'enum'"
        class="arg-input"
        :value="(values[name] ?? (def as any).default ?? '') as string"
        @change="e => setValue(name, (e.target as HTMLSelectElement).value)"
      >
        <option value="">—</option>
        <option v-for="opt in (def as any).options" :key="opt" :value="opt">{{ opt }}</option>
      </select>

      <button
        v-else-if="def.type === 'file'"
        class="arg-file-btn"
        @click="pickFile(name, def)"
        :title="(values[name] as string) || ''"
      >{{ formatFilePath(values[name]) }}</button>

      <select
        v-else-if="def.type === 'columnSelect'"
        class="arg-input"
        :value="(values[name] ?? '') as string"
        @change="e => setValue(name, (e.target as HTMLSelectElement).value)"
      >
        <option value="">—</option>
        <option
          v-for="col in columnsForPort((def as any).sourcePort)"
          :key="col.name"
          :value="col.name"
        >{{ col.name }}</option>
      </select>
    </div>
  </div>
</template>

<style scoped>
.arg-renderer { display: flex; flex-direction: column; gap: 6px; }
.arg-row { display: flex; flex-direction: column; gap: 2px; }
.arg-label {
  font-size: 10px; color: var(--text-secondary);
  text-transform: uppercase; letter-spacing: 0.04em;
}
.arg-input {
  background: var(--bg-tertiary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 4px 6px; font-size: 11px; font-family: inherit;
  width: 100%;
}
.arg-input:focus { outline: none; border-color: var(--accent); }
.arg-check-wrap { padding: 2px 0; }
.arg-file-btn {
  background: var(--bg-tertiary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 4px 6px; font-size: 11px; cursor: pointer; text-align: left;
  font-family: inherit;
  width: 100%;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.arg-file-btn:hover { border-color: var(--accent); }
</style>
