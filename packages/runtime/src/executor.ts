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
 * Hard cap on a single block's run(). The longest legitimate operation we've
 * seen is the polars Q3 window-rank at ~2s on 50M rows, so 60s gives ~30×
 * headroom while still catching AI-generated blocks that await a promise
 * that never resolves (the actual failure mode that motivated this).
 */
const BLOCK_RUN_TIMEOUT_MS = 60_000

declare const clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
declare const setTimeout: (cb: () => void, ms: number) => { ref?: () => void }

function runWithTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `Block execution exceeded ${ms / 1000}s — likely an unresolved promise inside run() (e.g. \`await new Promise(() => {})\` or a hung engine call).`,
          ),
        ),
      ms,
    )
  })
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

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

            // Call validate() if it exists. Wrap in try/catch so a thrown
            // exception (e.g. an AI-generated block with a wrong signature)
            // surfaces as a validationError in the UI rather than rejecting
            // the whole executePlan and leaving the node stuck on `running`.
            if (model.validate) {
              let errors
              try {
                errors = model.validate(wfNode.args, inputSchemas)
              } catch (err) {
                const message = err instanceof Error ? err.message : String(err)
                const valStatus: NodeStatus = {
                  state: 'validationError',
                  errors: [{ message: `Block validate() crashed: ${message}` }],
                }
                statusMap.set(nodeId, valStatus)
                onStatus(nodeId, valStatus)
                markDescendantsBlocked(nodeId, blocked, scheduler, statusMap, onStatus)
                return
              }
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
              await runWithTimeout(
                Promise.resolve().then(() => model.run(ctx)),
                BLOCK_RUN_TIMEOUT_MS,
              )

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
