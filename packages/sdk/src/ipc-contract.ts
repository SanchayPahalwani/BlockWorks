// @blockwork/sdk — Typed IPC contract between Electron renderer and main process

import type { BlockManifest } from './block.js'
import type { ColumnSchema, FrameSchema } from './schema.js'
import type { NodeStatus } from './errors.js'
import type { Workflow } from './workflow.js'

/**
 * The complete typed IPC contract for BlockWorks.
 *
 * Every method here corresponds to an `ipcMain.handle()` / `ipcRenderer.invoke()`
 * pair. Grouping by namespace keeps the API organized and makes it easy to
 * generate type-safe preload bindings.
 */
export interface BlockworkIPC {
  /** Data engine operations — all delegate to the Rust/WASM columnar engine */
  engine: {
    /** Load a CSV file and return the new frame ID */
    loadCsv(path: string, maxRows?: number): Promise<string>
    /** Get the schema of a frame */
    schema(frameId: string): Promise<FrameSchema>
    /** Filter rows and return a new frame ID */
    filter(frameId: string, column: string, op: string, value: string): Promise<string>
    /** Aggregate rows and return a new frame ID */
    aggregate(frameId: string, groupBy: string[], opsJson: string): Promise<string>
    /** Sort rows and return a new frame ID */
    sort(frameId: string, column: string, ascending: boolean): Promise<string>
    /** Get a paginated JSON snapshot of the frame */
    toJsonPage(frameId: string, offset: number, limit: number): Promise<string>
    /** Read all values from a single column */
    getColumnData(frameId: string, column: string): Promise<unknown[]>
    /** List column names */
    columnNames(frameId: string): Promise<string[]>
    /** Get the row count */
    rowCount(frameId: string): Promise<number>
    /** Release a frame's memory */
    dropFrame(frameId: string): Promise<void>
  }

  /** Workflow orchestration — manages the DAG, execution, and schema propagation */
  workflow: {
    /** Push the full workflow state from the renderer to the runtime */
    sync(workflow: Workflow): Promise<void>
    /** Invalidate a node and re-execute it (and its dependents) */
    invalidateAndExecute(nodeId: string): Promise<void>
    /** Execute all nodes in topological order */
    executeAll(): Promise<void>
    /** Get the columns available on a specific port of a node */
    getAvailableColumns(nodeId: string, port: string): Promise<ColumnSchema[]>
    /** Save the workflow to a JSON file */
    saveWorkflow(path: string): Promise<void>
    /** Load a workflow from a JSON file */
    loadWorkflow(path: string): Promise<Workflow>

    // --- Event subscriptions (return unsubscribe functions) ---

    /** Subscribe to node status changes */
    onNodeStatus(cb: (event: { nodeId: string; status: NodeStatus }) => void): () => void
    /** Subscribe to schema updates across the graph */
    onSchemasUpdated(
      cb: (schemas: Record<string, Record<string, FrameSchema | null>>) => void,
    ): () => void
    /** Subscribe to execution-complete events */
    onExecutionDone(cb: () => void): () => void
  }

  /** Block registry — listing and dynamic registration */
  registry: {
    /** List all registered block manifests */
    listBlocks(): Promise<BlockManifest[]>
    /** Register a dynamically-generated block (e.g. from AI) */
    registerDynamic(manifest: BlockManifest, code: string): Promise<void>
  }

  /** AI-powered block generation */
  ai: {
    /**
     * Ask the AI to generate a block from a natural-language description.
     * Returns the manifest, source code, and a summary of the canvas context
     * the model was grounded against (used by the UI to show a hint).
     */
    generateBlock(
      description: string,
      name: string | undefined,
      apiKey: string,
    ): Promise<{
      manifest: BlockManifest
      code: string
      contextSummary: { nodeCount: number; nodesWithSchemas: number }
    }>
  }

  /** File-system dialogs */
  fs: {
    /** Open a file-selection dialog. Returns the chosen path or `null` if cancelled. */
    selectFile(
      filters?: { name: string; extensions: string[] }[],
    ): Promise<string | null>
    /** Open a save-file dialog. Returns the chosen path or `null` if cancelled. */
    selectSaveFile(
      filters?: { name: string; extensions: string[] }[],
    ): Promise<string | null>
  }
}
