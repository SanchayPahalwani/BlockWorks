import { ref } from 'vue'
import type { BlockManifest } from '@blockwork/sdk'
import { useBlockManifests } from './useBlockManifests'
import { useWorkflowStore } from '../stores/workflow'

export interface GeneratedBlock {
  manifest: BlockManifest
  code: string
}

export function useAIBlockGenerator() {
  const isGenerating = ref(false)
  const error = ref<string | null>(null)
  const result = ref<GeneratedBlock | null>(null)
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
      await window.blockwork.registry.registerDynamic(result.value.manifest, result.value.code)
      await manifests.refresh()
      const workflow = useWorkflowStore()
      const count = workflow.nodes.length
      workflow.addNode(result.value.manifest.id, { x: 100 + count * 30, y: 100 + count * 30 })
      clear()
    } catch (err: unknown) {
      error.value = (err as Error)?.message || String(err)
    }
  }

  function clear() {
    result.value = null
    error.value = null
  }

  return { isGenerating, error, result, apiKey, setApiKey, generateBlock, addToCanvas, loadDemo, clear }
}
