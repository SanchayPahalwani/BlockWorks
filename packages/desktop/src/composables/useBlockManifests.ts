import { ref, onMounted } from 'vue'
import type { BlockManifest } from '@blockwork/sdk'

const manifests = ref<Map<string, BlockManifest>>(new Map())
const loaded = ref(false)

export function useBlockManifests() {
  async function fetchManifests() {
    const list = await window.blockwork.registry.listBlocks()
    const m = new Map<string, BlockManifest>()
    for (const manifest of list) m.set(manifest.id, manifest)
    manifests.value = m
    loaded.value = true
  }

  onMounted(() => {
    if (!loaded.value) fetchManifests()
  })

  function getManifest(blockId: string): BlockManifest | undefined {
    return manifests.value.get(blockId)
  }

  function listManifests(): BlockManifest[] {
    return [...manifests.value.values()]
  }

  return { manifests, loaded, getManifest, listManifests, refresh: fetchManifests }
}
