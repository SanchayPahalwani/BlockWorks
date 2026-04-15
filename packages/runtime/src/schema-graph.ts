// @blockwork/runtime — Schema propagation graph

import type {
  Workflow,
  FrameSchema,
  ColumnSchema,
  InputSchemaMap,
} from '@blockwork/sdk'
import type { Registry } from './registry.js'
import type { FrameStore } from './store.js'

/**
 * Propagates schemas through the DAG, computing output schemas for each node.
 */
export interface SchemaGraph {
  /**
   * Walk the DAG forward from a node, computing output schemas for each visited node.
   * Returns a map of nodeId -> Record<outputPort, FrameSchema | null>.
   */
  propagate(fromNodeId: string): Map<string, Record<string, FrameSchema | null>>
  /**
   * Get the available columns for a specific input port of a node.
   * Finds the upstream connection and returns the output schema columns.
   */
  getAvailableColumns(nodeId: string, inputPort: string): ColumnSchema[]
}

/**
 * Create a schema graph for propagating schemas through the workflow.
 */
export function createSchemaGraph(
  workflow: Workflow,
  registry: Registry,
  store: FrameStore,
): SchemaGraph {
  // Build forward adjacency: nodeId -> downstream nodeIds
  const forward = new Map<string, Set<string>>()
  for (const node of workflow.nodes) {
    forward.set(node.instanceId, new Set())
  }
  for (const conn of workflow.connections) {
    if (!forward.has(conn.from.nodeId)) forward.set(conn.from.nodeId, new Set())
    forward.get(conn.from.nodeId)!.add(conn.to.nodeId)
  }

  function buildInputSchemaMap(nodeId: string, schemaCache: Map<string, Record<string, FrameSchema | null>>): InputSchemaMap {
    const inputSchemas: InputSchemaMap = {}

    for (const conn of workflow.connections) {
      if (conn.to.nodeId === nodeId) {
        const upstreamNodeId = conn.from.nodeId
        const upstreamPort = conn.from.port
        const inputPort = conn.to.port

        // Try schema cache first (from propagation), then fall back to FrameStore
        const cached = schemaCache.get(upstreamNodeId)
        if (cached && upstreamPort in cached) {
          inputSchemas[inputPort] = cached[upstreamPort]
        } else {
          const frameRef = store.get(upstreamNodeId, upstreamPort)
          if (frameRef) {
            inputSchemas[inputPort] = {
              columns: frameRef.columns,
              rowCount: frameRef.rowCount,
            }
          } else {
            inputSchemas[inputPort] = null
          }
        }
      }
    }

    return inputSchemas
  }

  return {
    propagate(fromNodeId: string): Map<string, Record<string, FrameSchema | null>> {
      const result = new Map<string, Record<string, FrameSchema | null>>()

      // BFS forward from the given node
      const visited = new Set<string>()
      const queue = [fromNodeId]
      visited.add(fromNodeId)

      while (queue.length > 0) {
        const currentNodeId = queue.shift()!

        // Find the workflow node
        const wfNode = workflow.nodes.find((n) => n.instanceId === currentNodeId)
        if (!wfNode) continue

        // Get the block manifest to check if outputSchema is available
        const manifest = registry.getManifest(wfNode.blockId)
        if (!manifest) continue

        // Instantiate the block to call outputSchema
        try {
          const model = registry.instantiate(wfNode.blockId)
          if (model.outputSchema) {
            const inputSchemas = buildInputSchemaMap(currentNodeId, result)
            const outputSchemas = model.outputSchema(inputSchemas, wfNode.args)
            result.set(currentNodeId, outputSchemas)
          }
        } catch {
          // If instantiation or outputSchema fails, skip this node
        }

        // Enqueue downstream nodes
        const children = forward.get(currentNodeId)
        if (children) {
          for (const child of children) {
            if (!visited.has(child)) {
              visited.add(child)
              queue.push(child)
            }
          }
        }
      }

      return result
    },

    getAvailableColumns(nodeId: string, inputPort: string): ColumnSchema[] {
      // Find the connection going TO nodeId:inputPort
      const conn = workflow.connections.find(
        (c) => c.to.nodeId === nodeId && c.to.port === inputPort,
      )
      if (!conn) return []

      const upstreamNodeId = conn.from.nodeId
      const upstreamPort = conn.from.port

      // Check the FrameStore for stored schema
      const frameRef = store.get(upstreamNodeId, upstreamPort)
      if (frameRef) {
        return frameRef.columns
      }

      return []
    },
  }
}
