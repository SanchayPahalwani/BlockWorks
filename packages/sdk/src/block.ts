// @blockwork/sdk — Block manifest and model types

import type { ArgDef } from './args.js'
import type { BlockContext } from './context.js'
import type { ValidationError } from './errors.js'
import type { PortDef } from './ports.js'
import type { FrameSchema, InputSchemaMap } from './schema.js'

/**
 * The serializable manifest of a block — everything the host needs to know
 * about a block *without* executing it.
 *
 * This is sent over IPC to the renderer for the block palette, node inspector,
 * and AI code generation.
 */
export interface BlockManifest {
  /** Unique block identifier, e.g. `'core/filter'` */
  readonly id: string
  /** SemVer version string */
  readonly version: string
  /** Short display name, e.g. `'Filter Rows'` */
  readonly name: string
  /** One-sentence description of what the block does */
  readonly description: string
  /** Named input port definitions */
  readonly inputs: (PortDef & { readonly name: string })[]
  /** Named output port definitions */
  readonly outputs: (PortDef & { readonly name: string })[]
  /** Named argument definitions */
  readonly args: (ArgDef & { readonly name: string })[]
}

/**
 * The runtime interface of a block instance — created by a `BlockFactory`.
 *
 * The runtime calls `validate()` before `run()`, and `outputSchema()` whenever
 * input schemas change (for downstream schema propagation).
 */
export interface BlockModel {
  /**
   * Validate argument values and input schemas before execution.
   * Return an empty array if everything is valid.
   */
  validate?(args: Record<string, unknown>, inputs: InputSchemaMap): ValidationError[]

  /**
   * Compute output schemas from the current inputs and args.
   * Called whenever upstream schemas change, enabling live schema propagation.
   */
  outputSchema?(
    inputs: InputSchemaMap,
    args: Record<string, unknown>,
  ): Record<string, FrameSchema | null>

  /**
   * Execute the block's core logic.
   * Read inputs via `ctx.getInput()`, call `ctx.engine.*`, and write
   * results via `ctx.setOutput()`.
   */
  run(ctx: BlockContext): Promise<void>
}

/** Factory function that creates a fresh `BlockModel` instance */
export type BlockFactory = () => BlockModel

/**
 * A complete block definition — manifest plus factory.
 * This is what `defineBlock()` returns and what the registry stores.
 */
export interface BlockDefinition {
  readonly manifest: BlockManifest
  readonly factory: BlockFactory
}
