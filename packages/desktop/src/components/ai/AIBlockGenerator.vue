<script setup lang="ts">
import { ref, computed } from 'vue'
import { useAIBlockGenerator } from '../../composables/useAIBlockGenerator'
import { useBlockManifests } from '../../composables/useBlockManifests'
import { useWorkflowStore } from '../../stores/workflow'
import highValueFilterDemo from '../../fixtures/ai-demo-blocks/high-value-filter.json'
import regionSummaryDemo from '../../fixtures/ai-demo-blocks/region-summary.json'
import multiColumnStatsDemo from '../../fixtures/ai-demo-blocks/multi-column-stats.json'
import type { BlockManifest } from '@blockwork/sdk'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const {
  isGenerating,
  error,
  result,
  lastContextSummary,
  apiKey,
  setApiKey,
  generateBlock,
  addToCanvas,
  loadDemo,
  clear,
} = useAIBlockGenerator()
const manifests = useBlockManifests()
const workflow = useWorkflowStore()

// Pre-generation: count nodes on the canvas; schemas are populated post-Execute
// (we don't know `nodesWithSchemas` until the handler tells us in its response).
const liveNodeCount = computed(() => workflow.nodes.length)

const contextHint = computed<string | null>(() => {
  if (lastContextSummary.value) {
    const { nodeCount, nodesWithSchemas } = lastContextSummary.value
    if (nodeCount === 0) return null
    return `Used context from ${nodeCount} node${nodeCount === 1 ? '' : 's'} (${nodesWithSchemas} with schemas).`
  }
  if (liveNodeCount.value === 0) return null
  return `Using context from ${liveNodeCount.value} node${liveNodeCount.value === 1 ? '' : 's'} on the canvas. Run Execute first for best results.`
})

const description = ref('')
const blockName = ref('')

function close() {
  emit('update:open', false)
  clear()
  description.value = ''
  blockName.value = ''
}

async function onGenerate() {
  if (!description.value.trim()) return
  await generateBlock(description.value, blockName.value || undefined)
}

async function onAdd() {
  await addToCanvas(manifests)
  if (!error.value) close()
}

function onApiKeyInput(e: Event) {
  setApiKey((e.target as HTMLInputElement).value)
}

const demos = [
  { label: 'High Value Filter', data: highValueFilterDemo as any },
  { label: 'Region Summary', data: regionSummaryDemo as any },
  { label: 'Mean by Group', data: multiColumnStatsDemo as any },
]

function pickDemo(d: { manifest: BlockManifest; code: string }) {
  loadDemo(d)
}

const codePreview = computed(() => {
  if (!result.value) return ''
  return result.value.code
})
</script>

<template>
  <div v-if="props.open" class="ai-modal-backdrop" @click.self="close">
    <div class="ai-modal">
      <header class="modal-head">
        <h2>Generate Block with AI</h2>
        <button class="close-btn" @click="close">×</button>
      </header>

      <div class="modal-body">
        <section class="form-section">
          <label class="field-label">Description</label>
          <textarea
            v-model="description"
            class="field-area"
            rows="3"
            placeholder="e.g. Filter rows where revenue is above a threshold"
          />

          <label class="field-label">Block Name (optional)</label>
          <input v-model="blockName" class="field-input" placeholder="e.g. Revenue Filter" />

          <label class="field-label">Anthropic API Key</label>
          <input
            type="password"
            class="field-input"
            :value="apiKey"
            @input="onApiKeyInput"
            placeholder="sk-ant-…"
          />

          <div v-if="contextHint" class="context-hint">{{ contextHint }}</div>

          <div class="btn-row">
            <button class="btn-primary" :disabled="isGenerating || !description.trim()" @click="onGenerate">
              {{ isGenerating ? 'Generating…' : 'Generate' }}
            </button>
            <button class="btn-ghost" @click="close">Cancel</button>
          </div>

          <div v-if="error" class="error-box">
            <div class="error-title">Couldn't reach Claude</div>
            <div class="error-detail">{{ error }}</div>
            <div class="error-hint">No problem — pick a demo block below.</div>
          </div>
        </section>

        <section v-if="result" class="result-section">
          <div class="result-head">
            <span class="result-title">{{ result.manifest.name }}</span>
            <span class="result-id">{{ result.manifest.id }}</span>
          </div>
          <div class="result-desc">{{ result.manifest.description }}</div>
          <pre class="result-code">{{ codePreview }}</pre>
          <div class="btn-row">
            <button class="btn-primary" @click="onAdd">Add to Canvas</button>
            <button class="btn-ghost" @click="onGenerate">Regenerate</button>
          </div>
        </section>

        <section class="demo-section">
          <div class="demo-head">Try Demo Blocks (no API key needed)</div>
          <div class="demo-btns">
            <button
              v-for="d in demos"
              :key="d.data.manifest.id"
              class="btn-demo"
              @click="pickDemo(d.data)"
            >
              {{ d.label }}
            </button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ai-modal-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.55);
  display: flex; align-items: center; justify-content: center;
  z-index: 1000;
}
.ai-modal {
  width: 680px; max-width: 90vw; max-height: 85vh; overflow: hidden;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex; flex-direction: column;
}
.modal-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 16px; border-bottom: 1px solid var(--border);
  background: var(--bg-tertiary);
}
.modal-head h2 { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.close-btn {
  background: transparent; border: none; color: var(--text-muted);
  font-size: 22px; line-height: 1; cursor: pointer; padding: 0 4px;
}
.close-btn:hover { color: var(--text-primary); }
.modal-body { overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 18px; }
.form-section, .result-section, .demo-section { display: flex; flex-direction: column; gap: 6px; }
.field-label {
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
  color: var(--text-muted); margin-top: 4px;
}
.field-input, .field-area {
  background: var(--bg-tertiary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 6px 8px; font-family: inherit; font-size: 12px;
}
.field-area { font-family: var(--font-mono); resize: vertical; }
.field-input:focus, .field-area:focus { outline: none; border-color: var(--accent); }
.btn-row { display: flex; gap: 8px; margin-top: 4px; }
.btn-primary {
  background: var(--accent); color: white;
  border: none; border-radius: var(--radius-sm);
  padding: 6px 14px; font-size: 12px; cursor: pointer;
}
.btn-primary:disabled { opacity: 0.5; cursor: default; }
.btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
.btn-ghost {
  background: transparent; color: var(--text-secondary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 6px 14px; font-size: 12px; cursor: pointer;
}
.btn-ghost:hover { color: var(--text-primary); border-color: var(--border-light); }
.context-hint {
  font-size: 11px; color: var(--text-secondary);
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 6px 8px;
  margin-top: 4px;
}
.error-box {
  background: rgba(233,69,96,0.12); color: var(--accent-danger);
  border: 1px solid var(--accent-danger); border-radius: var(--radius-sm);
  padding: 8px; font-size: 11px;
  display: flex; flex-direction: column; gap: 4px;
}
.error-title { font-weight: 600; }
.error-detail { color: var(--text-secondary); font-family: var(--font-mono); font-size: 10px; }
.error-hint { color: var(--text-secondary); font-style: italic; }
.result-section { border-top: 1px solid var(--border); padding-top: 12px; }
.result-head { display: flex; align-items: baseline; gap: 8px; }
.result-title { font-weight: 600; color: var(--text-primary); }
.result-id { font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); }
.result-desc { font-size: 12px; color: var(--text-secondary); }
.result-code {
  background: var(--bg-primary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 8px; font-size: 11px; font-family: var(--font-mono);
  max-height: 200px; overflow: auto;
  white-space: pre-wrap; word-break: break-word;
}
.demo-section { border-top: 1px solid var(--border); padding-top: 12px; }
.demo-head {
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
  color: var(--text-muted);
}
.demo-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.btn-demo {
  background: var(--bg-tertiary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  padding: 6px 10px; font-size: 11px; cursor: pointer;
}
.btn-demo:hover { border-color: var(--accent); }
</style>
