// @blockwork/runtime — Block registry

import type { BlockDefinition, BlockManifest, BlockModel } from '@blockwork/sdk'

/**
 * A registry that stores block definitions and can instantiate block models.
 */
export interface Registry {
  /** Register a block definition (manifest + factory). Validates before storing. */
  register(definition: BlockDefinition): void
  /** Look up a manifest by block ID. */
  getManifest(blockId: string): BlockManifest | undefined
  /** Create a fresh BlockModel instance for the given block ID. */
  instantiate(blockId: string): BlockModel
  /** List all registered manifests. */
  listBlocks(): BlockManifest[]
}

/**
 * Create a new block registry.
 */
export function createRegistry(): Registry {
  const manifests = new Map<string, BlockManifest>()
  const factories = new Map<string, () => BlockModel>()

  return {
    register(definition: BlockDefinition): void {
      const { manifest, factory } = definition

      if (!manifest?.id) {
        throw new Error('BlockDefinition manifest must have an id')
      }
      if (!manifest.name) {
        throw new Error(`BlockDefinition "${manifest.id}" manifest must have a name`)
      }
      if (typeof factory !== 'function') {
        throw new Error(`BlockDefinition "${manifest.id}" factory must be a function`)
      }

      // Validate that the factory produces an object with a run method
      const instance = factory()
      if (!instance || typeof instance.run !== 'function') {
        throw new Error(
          `BlockDefinition "${manifest.id}" factory must produce an object with a run() method`,
        )
      }

      manifests.set(manifest.id, manifest)
      factories.set(manifest.id, factory)
    },

    getManifest(blockId: string): BlockManifest | undefined {
      return manifests.get(blockId)
    },

    instantiate(blockId: string): BlockModel {
      const factory = factories.get(blockId)
      if (!factory) {
        throw new Error(`Block "${blockId}" is not registered`)
      }
      return factory()
    },

    listBlocks(): BlockManifest[] {
      return [...manifests.values()]
    },
  }
}
