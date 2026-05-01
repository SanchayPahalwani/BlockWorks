// @blockwork/sdk — Block authoring SDK
// Types and builder functions for the Blockwork ecosystem

// --- Schema types ---
export type { ColumnDType, ColumnSchema, FrameSchema, InputSchemaMap } from './schema.js'

// --- Port types & builders ---
export type { PortDef } from './ports.js'
export { port } from './ports.js'

// --- Arg types & builders ---
export type {
  ArgDef,
  StringArgDef,
  NumberArgDef,
  BooleanArgDef,
  EnumArgDef,
  FileArgDef,
  ColumnSelectArgDef,
} from './args.js'
export { arg, input } from './args.js'

// --- Context types ---
export type { FrameRef, EngineAPI, Logger, BlockContext } from './context.js'

// --- Error & status types ---
export type { ValidationError, NodeStatus } from './errors.js'

// --- Workflow types ---
export type { WorkflowNode, Connection, Workflow } from './workflow.js'

// --- Block types ---
export type { BlockManifest, BlockModel, BlockFactory, BlockDefinition } from './block.js'

// --- defineBlock() ---
export { defineBlock } from './define-block.js'

// --- IPC contract ---
export type { BlockworkIPC } from './ipc-contract.js'
