// @blockwork/runtime — DAG scheduler

import type { Workflow } from '@blockwork/sdk'

/**
 * An execution plan consisting of levels of node IDs that can run in parallel.
 */
export interface ExecutionPlan {
  levels: string[][]
}

/**
 * Manages DAG topology, dirty tracking, and execution planning.
 */
export interface Scheduler {
  /** Rebuild the DAG from the workflow. */
  rebuild(workflow: Workflow): void
  /** Mark a node (and its descendants) as dirty. */
  invalidate(nodeId: string): void
  /** Compute an execution plan (parallel levels) for all dirty nodes, then clear dirty set. */
  getExecutionPlan(): ExecutionPlan
  /** Get all descendants of a node (BFS forward). */
  getDescendants(nodeId: string): string[]
  /** Check if adding from->to would create a cycle. Returns false if it would. */
  validateConnection(fromNodeId: string, toNodeId: string): boolean
}

/**
 * Create a scheduler for the given workflow.
 */
export function createScheduler(initialWorkflow: Workflow): Scheduler {
  // Forward adjacency: nodeId -> set of downstream nodeIds
  let forward = new Map<string, Set<string>>()
  // Reverse adjacency: nodeId -> set of upstream nodeIds
  let reverse = new Map<string, Set<string>>()
  // All node IDs in the workflow
  let allNodes = new Set<string>()
  // Dirty nodes that need re-execution
  const dirty = new Set<string>()

  function buildMaps(workflow: Workflow): void {
    forward = new Map<string, Set<string>>()
    reverse = new Map<string, Set<string>>()
    allNodes = new Set<string>()

    for (const node of workflow.nodes) {
      allNodes.add(node.instanceId)
      forward.set(node.instanceId, new Set())
      reverse.set(node.instanceId, new Set())
    }

    for (const conn of workflow.connections) {
      const fromId = conn.from.nodeId
      const toId = conn.to.nodeId
      if (!forward.has(fromId)) forward.set(fromId, new Set())
      if (!reverse.has(toId)) reverse.set(toId, new Set())
      forward.get(fromId)!.add(toId)
      reverse.get(toId)!.add(fromId)
    }
  }

  // Build initial maps
  buildMaps(initialWorkflow)

  function bfsForward(startId: string): string[] {
    const visited = new Set<string>()
    const queue = [startId]
    visited.add(startId)
    const result: string[] = []

    while (queue.length > 0) {
      const current = queue.shift()!
      const children = forward.get(current)
      if (children) {
        for (const child of children) {
          if (!visited.has(child)) {
            visited.add(child)
            result.push(child)
            queue.push(child)
          }
        }
      }
    }
    return result
  }

  return {
    rebuild(workflow: Workflow): void {
      buildMaps(workflow)
      dirty.clear()
    },

    invalidate(nodeId: string): void {
      dirty.add(nodeId)
      for (const desc of bfsForward(nodeId)) {
        dirty.add(desc)
      }
    },

    getExecutionPlan(): ExecutionPlan {
      if (dirty.size === 0) {
        return { levels: [] }
      }

      // Kahn's algorithm on the subgraph of dirty nodes
      // Compute in-degree for each dirty node (only counting edges within dirty set)
      const inDegree = new Map<string, number>()
      for (const nodeId of dirty) {
        inDegree.set(nodeId, 0)
      }
      for (const nodeId of dirty) {
        const deps = reverse.get(nodeId)
        if (deps) {
          let count = 0
          for (const dep of deps) {
            if (dirty.has(dep)) count++
          }
          inDegree.set(nodeId, count)
        }
      }

      const levels: string[][] = []
      let currentLevel = [...dirty].filter((id) => inDegree.get(id) === 0)

      while (currentLevel.length > 0) {
        levels.push(currentLevel)
        const nextLevel: string[] = []
        for (const nodeId of currentLevel) {
          const children = forward.get(nodeId)
          if (children) {
            for (const child of children) {
              if (dirty.has(child)) {
                const newDeg = inDegree.get(child)! - 1
                inDegree.set(child, newDeg)
                if (newDeg === 0) {
                  nextLevel.push(child)
                }
              }
            }
          }
        }
        currentLevel = nextLevel
      }

      dirty.clear()
      return { levels }
    },

    getDescendants(nodeId: string): string[] {
      return bfsForward(nodeId)
    },

    validateConnection(fromNodeId: string, toNodeId: string): boolean {
      // Returns false if adding from->to would create a cycle
      // A cycle exists if toNodeId can already reach fromNodeId
      if (fromNodeId === toNodeId) return false

      // DFS from toNodeId using existing edges to see if we can reach fromNodeId
      const visited = new Set<string>()
      const stack = [toNodeId]

      while (stack.length > 0) {
        const current = stack.pop()!
        if (current === fromNodeId) return false // cycle detected
        if (visited.has(current)) continue
        visited.add(current)
        const children = forward.get(current)
        if (children) {
          for (const child of children) {
            if (!visited.has(child)) {
              stack.push(child)
            }
          }
        }
      }

      return true // no cycle
    },
  }
}
