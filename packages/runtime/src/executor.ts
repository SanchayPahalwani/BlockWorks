// @blockwork/runtime — DAG executor

/* eslint-disable no-console */
declare const console: {
  log(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

import type {
  EngineAPI,
  BlockContext,
  FrameRef,
  InputSchemaMap,
  NodeStatus,
  Workflow,
  Logger,
} from '@blockwork/sdk'
import type { Registry } from './registry.js'
import type { FrameStore } from './store.js'
import type { Scheduler, ExecutionPlan } from './scheduler.js'

/**
 * Executes an execution plan level-by-level, running nodes in parallel within each level.
 */
export interface Executor {
  /**
   * Execute an execution plan. Calls onStatus for each node as it progresses.
   * Returns a map of nodeId -> final NodeStatus.
   */
  executePlan(
    plan: ExecutionPlan,
    onStatus: (nodeId: string, status: NodeStatus) => void,
  ): Promise<Map<string, NodeStatus>>
}

/**
 * Create an executor for the given workflow.
 */
export function createExecutor(
  engine: EngineAPI,
  registry: Registry,
  store: FrameStore,
  workflow: Workflow,
  scheduler: Scheduler,
): Executor {
  return {
    async executePlan(plan, onStatus) {
      const statusMap = new Map<string, NodeStatus>()
      const blocked = new Set<string>()

      for (const level of plan.levels) {
        await Promise.all(
          level.map(async (nodeId) => {
            // Check if blocked by upstream failure
            if (blocked.has(nodeId)) {
              const status: NodeStatus = { state: 'blocked', blockedBy: nodeId }
              statusMap.set(nodeId, status)
              onStatus(nodeId, status)
              return
            }

            // Find the WorkflowNode
            const wfNode = workflow.nodes.find((n) => n.instanceId === nodeId)
            if (!wfNode) return

            // Emit running
            const runningStatus: NodeStatus = { state: 'running' }
            statusMap.set(nodeId, runningStatus)
            onStatus(nodeId, runningStatus)

            // Instantiate the block
            let model
            try {
              model = registry.instantiate(wfNode.blockId)
            } catch (err) {
              const errorStatus: NodeStatus = {
                state: 'error',
                error: {
                  message: err instanceof Error ? err.message : String(err),
                  stack: err instanceof Error ? err.stack : undefined,
                  timestamp: Date.now(),
                },
              }
              statusMap.set(nodeId, errorStatus)
              onStatus(nodeId, errorStatus)
              markDescendantsBlocked(nodeId, blocked, scheduler, statusMap, onStatus)
              return
            }

            // Build input schemas
            const inputSchemas: InputSchemaMap = {}
            for (const conn of workflow.connections) {
              if (conn.to.nodeId === nodeId) {
                const frameRef = store.get(conn.from.nodeId, conn.from.port)
                if (frameRef) {
                  inputSchemas[conn.to.port] = {
                    columns: frameRef.columns,
                    rowCount: frameRef.rowCount,
                  }
                } else {
                  inputSchemas[conn.to.port] = null
                }
              }
            }

            // Call validate() if it exists
            if (model.validate) {
              const errors = model.validate(wfNode.args, inputSchemas)
              if (errors.length > 0) {
                const valStatus: NodeStatus = { state: 'validationError', errors }
                statusMap.set(nodeId, valStatus)
                onStatus(nodeId, valStatus)
                markDescendantsBlocked(nodeId, blocked, scheduler, statusMap, onStatus)
                return
              }
            }

            // Build BlockContext
            const pendingOutputs: Record<string, string> = {}

            const log: Logger = {
              info: (msg: string) => console.log(`[${nodeId}]`, msg),
              warn: (msg: string) => console.warn(`[${nodeId}]`, msg),
              error: (msg: string) => console.error(`[${nodeId}]`, msg),
            }

            const ctx: BlockContext = {
              args: wfNode.args,
              getInput(port: string): FrameRef | null {
                // Find connection going to this node's input port
                const conn = workflow.connections.find(
                  (c) => c.to.nodeId === nodeId && c.to.port === port,
                )
                if (!conn) return null
                return store.get(conn.from.nodeId, conn.from.port)
              },
              setOutput(port: string, frameId: string): void {
                pendingOutputs[port] = frameId
              },
              inputSchemas,
              engine,
              log,
            }

            // Execute
            const startTime = Date.now()
            try {
              await model.run(ctx)

              // Store pending outputs
              for (const [port, frameId] of Object.entries(pendingOutputs)) {
                await store.set(nodeId, port, frameId, engine)
              }

              const durationMs = Date.now() - startTime
              const outputFrameIds: Record<string, string> = { ...pendingOutputs }
              const outputRowCounts: Record<string, number> = {}
              for (const port of Object.keys(pendingOutputs)) {
                const frameRef = store.get(nodeId, port)
                if (frameRef) outputRowCounts[port] = frameRef.rowCount
              }
              const completedStatus: NodeStatus = {
                state: 'completed',
                durationMs,
                outputFrameIds,
                outputRowCounts,
              }
              statusMap.set(nodeId, completedStatus)
              onStatus(nodeId, completedStatus)
            } catch (err) {
              const errorStatus: NodeStatus = {
                state: 'error',
                error: {
                  message: err instanceof Error ? err.message : String(err),
                  stack: err instanceof Error ? err.stack : undefined,
                  timestamp: Date.now(),
                },
              }
              statusMap.set(nodeId, errorStatus)
              onStatus(nodeId, errorStatus)
              markDescendantsBlocked(nodeId, blocked, scheduler, statusMap, onStatus)
            }
          }),
        )
      }

      return statusMap
    },
  }
}

/** Mark all descendants of a failed node as blocked. */
function markDescendantsBlocked(
  nodeId: string,
  blocked: Set<string>,
  scheduler: Scheduler,
  statusMap: Map<string, NodeStatus>,
  onStatus: (nodeId: string, status: NodeStatus) => void,
): void {
  const descendants = scheduler.getDescendants(nodeId)
  for (const desc of descendants) {
    blocked.add(desc)
    const status: NodeStatus = { state: 'blocked', blockedBy: nodeId }
    statusMap.set(desc, status)
    onStatus(desc, status)
  }
}
