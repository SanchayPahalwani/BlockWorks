// @blockwork/sdk — Workflow graph types

/**
 * A single node in the workflow graph, representing one block instance.
 */
export interface WorkflowNode {
  /** Unique ID of this node within the workflow */
  readonly instanceId: string
  /** The block type this node instantiates (matches `BlockManifest.id`) */
  readonly blockId: string
  /** Current argument values set by the user */
  readonly args: Record<string, unknown>
  /** Canvas position for the visual editor */
  readonly position: { readonly x: number; readonly y: number }
}

/**
 * A directed edge connecting an output port of one node to an input port of another.
 */
export interface Connection {
  /** Unique ID of this connection */
  readonly id: string
  /** Source endpoint */
  readonly from: { readonly nodeId: string; readonly port: string }
  /** Destination endpoint */
  readonly to: { readonly nodeId: string; readonly port: string }
}

/**
 * A complete workflow — the top-level serializable document.
 */
export interface Workflow {
  /** Unique workflow ID */
  readonly id: string
  /** Human-readable workflow name */
  readonly name: string
  /** All nodes in the graph */
  readonly nodes: WorkflowNode[]
  /** All connections between nodes */
  readonly connections: Connection[]
}
