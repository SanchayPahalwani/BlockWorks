import { ref } from 'vue'
import type { BlockManifest } from '@blockwork/sdk'
import { useBlockManifests } from './useBlockManifests'
import { useWorkflowStore } from '../stores/workflow'

export interface GeneratedBlock {
  manifest: BlockManifest
  code: string
}

export interface ContextSummary {
  nodeCount: number
  nodesWithSchemas: number
}

export function useAIBlockGenerator() {
  const isGenerating = ref(false)
  const error = ref<string | null>(null)
  const result = ref<GeneratedBlock | null>(null)
  const lastContextSummary = ref<ContextSummary | null>(null)
  const apiKey = ref<string>(localStorage.getItem('blockwork.anthropicApiKey') || '')

  function setApiKey(key: string) {
    apiKey.value = key
    localStorage.setItem('blockwork.anthropicApiKey', key)
  }

  async function generateBlock(description: string, name?: string) {
    if (!apiKey.value) {
      error.value = 'Enter an Anthropic API key'
      return
    }
    isGenerating.value = true
    error.value = null
    result.value = null
    try {
      const resp = await window.blockwork.ai.generateBlock(description, name, apiKey.value)
      result.value = { manifest: resp.manifest, code: resp.code }
      lastContextSummary.value = resp.contextSummary
    } catch (err: unknown) {
      error.value = (err as Error)?.message || String(err)
    } finally {
      isGenerating.value = false
    }
  }

  function loadDemo(demo: GeneratedBlock) {
    result.value = demo
    error.value = null
  }

  async function addToCanvas(manifests: ReturnType<typeof useBlockManifests>) {
    if (!result.value) return
    try {
      // Deep-clone to strip Vue reactive proxies — contextBridge structured-clone
      // can't serialize them, and the manifest is plain JSON anyway.
      const rawManifest = JSON.parse(JSON.stringify(result.value.manifest)) as BlockManifest
      await window.blockwork.registry.registerDynamic(rawManifest, result.value.code)
      await manifests.refresh()
      const workflow = useWorkflowStore()
      const count = workflow.nodes.length
      workflow.addNode(rawManifest.id, { x: 100 + count * 30, y: 100 + count * 30 })
      clear()
    } catch (err: unknown) {
      error.value = (err as Error)?.message || String(err)
    }
  }

  function clear() {
    result.value = null
    error.value = null
    lastContextSummary.value = null
  }

  return {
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
  }
}
