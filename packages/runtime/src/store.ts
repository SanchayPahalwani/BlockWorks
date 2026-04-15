// @blockwork/runtime — Frame store

import type { EngineAPI, FrameRef } from '@blockwork/sdk'

/**
 * Stores frame references keyed by node+port, managing engine frame lifecycle.
 */
export interface FrameStore {
  /** Store a frame reference for a node's output port. Drops the old frame if different. */
  set(nodeId: string, port: string, frameId: string, engine: EngineAPI): Promise<void>
  /** Get the frame reference for a node's output port. */
  get(nodeId: string, port: string): FrameRef | null
  /** Get all output frame references for a node. */
  getNodeOutputs(nodeId: string): Record<string, FrameRef>
  /** Drop all frames for a node and remove entries. */
  dropNode(nodeId: string, engine: EngineAPI): Promise<void>
  /** Drop all stored frames and clear the store. */
  clear(engine: EngineAPI): Promise<void>
}

function makeKey(nodeId: string, port: string): string {
  return `${nodeId}:${port}`
}

/**
 * Create a new frame store.
 */
export function createFrameStore(): FrameStore {
  const frames = new Map<string, FrameRef>()

  return {
    async set(nodeId, port, frameId, engine) {
      const key = makeKey(nodeId, port)
      const existing = frames.get(key)

      // Drop old frame if it's a different one
      if (existing && existing.frameId !== frameId) {
        await engine.dropFrame(existing.frameId)
      }

      // Fetch schema from engine for the new frame
      const schema = await engine.schema(frameId)
      const ref: FrameRef = {
        frameId,
        columns: schema.columns,
        rowCount: schema.rowCount,
      }
      frames.set(key, ref)
    },

    get(nodeId, port) {
      return frames.get(makeKey(nodeId, port)) ?? null
    },

    getNodeOutputs(nodeId) {
      const result: Record<string, FrameRef> = {}
      const prefix = `${nodeId}:`
      for (const [key, ref] of frames) {
        if (key.startsWith(prefix)) {
          const port = key.slice(prefix.length)
          result[port] = ref
        }
      }
      return result
    },

    async dropNode(nodeId, engine) {
      const prefix = `${nodeId}:`
      const toDelete: string[] = []
      for (const [key, ref] of frames) {
        if (key.startsWith(prefix)) {
          toDelete.push(key)
          await engine.dropFrame(ref.frameId)
        }
      }
      for (const key of toDelete) {
        frames.delete(key)
      }
    },

    async clear(engine) {
      for (const ref of frames.values()) {
        await engine.dropFrame(ref.frameId)
      }
      frames.clear()
    },
  }
}
