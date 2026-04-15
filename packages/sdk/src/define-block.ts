// @blockwork/sdk — defineBlock(): the primary block authoring API
//
// This is the most important file in the SDK. It provides full type inference
// so that `ctx.args.*` is typed according to the arg definitions, and
// port names are constrained in `outputSchema()` and `validate()`.

import type {
  ArgDef,
  BooleanArgDef,
  ColumnSelectArgDef,
  EnumArgDef,
  FileArgDef,
  NumberArgDef,
  StringArgDef,
} from './args.js'
import type { BlockContext } from './context.js'
import type { BlockDefinition, BlockManifest, BlockModel } from './block.js'
import type { ValidationError } from './errors.js'
import type { PortDef } from './ports.js'
import type { FrameSchema } from './schema.js'

// ---------------------------------------------------------------------------
// Type-level arg resolution
// ---------------------------------------------------------------------------

/**
 * Maps a single `ArgDef` to its resolved runtime type.
 *
 * - `EnumArgDef<T>` → `T` (literal union preserved)
 * - `StringArgDef`  → `string`
 * - `NumberArgDef`  → `number`
 * - `BooleanArgDef` → `boolean`
 * - `FileArgDef`    → `string` (file path)
 * - `ColumnSelectArgDef` → `string` (column name)
 */
type ResolveArg<T extends ArgDef> = T extends EnumArgDef<infer U>
  ? U
  : T extends StringArgDef
    ? string
    : T extends NumberArgDef
      ? number
      : T extends BooleanArgDef
        ? boolean
        : T extends FileArgDef
          ? string
          : T extends ColumnSelectArgDef
            ? string
            : unknown

/**
 * Maps a record of `ArgDef`s to a record of their resolved runtime types.
 *
 * @example
 * ```ts
 * type Args = ResolvedArgs<{
 *   name: StringArgDef
 *   mode: EnumArgDef<'fast' | 'accurate'>
 * }>
 * // { name: string; mode: 'fast' | 'accurate' }
 * ```
 */
type ResolvedArgs<T extends Record<string, ArgDef>> = {
  [K in keyof T]: ResolveArg<T[K]>
}

// ---------------------------------------------------------------------------
// Config shape
// ---------------------------------------------------------------------------

type PortMap = Record<string, PortDef>
type ArgMap = Record<string, ArgDef>

/**
 * Configuration object accepted by `defineBlock()`.
 *
 * All three generic parameters (`TInputs`, `TOutputs`, `TArgs`) are inferred
 * from the object literal — you never need to specify them manually.
 */
interface BlockConfig<
  TInputs extends PortMap,
  TOutputs extends PortMap,
  TArgs extends ArgMap,
> {
  /** Unique block identifier, e.g. `'core/filter'` */
  id: string
  /** SemVer version string */
  version: string
  /** Short display name */
  name: string
  /** One-sentence description */
  description: string

  /** Input port definitions (keys become port names) */
  inputs: TInputs
  /** Output port definitions (keys become port names) */
  outputs: TOutputs
  /** Argument definitions (keys become arg names) */
  args: TArgs

  /**
   * Compute output schemas from the current inputs and args.
   * Called whenever upstream schemas change — enables live schema propagation
   * without executing the block.
   */
  outputSchema?(
    inputs: { [K in keyof TInputs]: FrameSchema | null },
    args: ResolvedArgs<TArgs>,
  ): { [K in keyof TOutputs]: FrameSchema | null }

  /**
   * Validate the current arg values and input schemas.
   * Return an empty array if everything is valid.
   */
  validate?(
    args: ResolvedArgs<TArgs>,
    inputs: { [K in keyof TInputs]: FrameSchema | null },
  ): ValidationError[]

  /**
   * Execute the block.
   *
   * `ctx.args` is fully typed according to the `args` definitions above.
   * Use `ctx.getInput(port)` / `ctx.setOutput(port, frameId)` for data flow,
   * and `ctx.engine.*` for columnar operations.
   */
  run(ctx: BlockContext<ResolvedArgs<TArgs>>): Promise<void>
}

// ---------------------------------------------------------------------------
// defineBlock()
// ---------------------------------------------------------------------------

/**
 * Define a block with full type inference.
 *
 * This is the primary API for block authors. Generic parameters are inferred
 * from the config object — you never need to specify them manually.
 *
 * @example
 * ```ts
 * import { defineBlock, arg, port } from '@blockwork/sdk'
 *
 * export default defineBlock({
 *   id: 'core/filter',
 *   version: '0.1.0',
 *   name: 'Filter Rows',
 *   description: 'Keep rows matching a condition',
 *   inputs:  { data: port.flexible('Input data') },
 *   outputs: { filtered: port.flexible('Filtered rows') },
 *   args: {
 *     column:   arg.columnSelect('data', { label: 'Column' }),
 *     operator: arg.enum(['eq', 'neq', 'gt', 'lt'] as const, { label: 'Operator' }),
 *     value:    arg.string({ label: 'Value', required: true }),
 *   },
 *   async run(ctx) {
 *     // ctx.args.operator is typed as 'eq' | 'neq' | 'gt' | 'lt'
 *     const input = ctx.getInput('data')!
 *     const out = await ctx.engine.filter(
 *       input.frameId, ctx.args.column, ctx.args.operator, ctx.args.value,
 *     )
 *     ctx.setOutput('filtered', out)
 *   },
 * })
 * ```
 *
 * @returns A `BlockDefinition` containing the manifest and a factory function.
 */
export function defineBlock<
  TInputs extends PortMap,
  TOutputs extends PortMap,
  TArgs extends ArgMap,
>(config: BlockConfig<TInputs, TOutputs, TArgs>): BlockDefinition {
  // Convert record-style ports/args to array-style for the manifest
  const inputsArray = Object.entries(config.inputs).map(([name, def]) => ({ name, ...def }))
  const outputsArray = Object.entries(config.outputs).map(([name, def]) => ({ name, ...def }))
  const argsArray = Object.entries(config.args).map(([name, def]) => ({ name, ...def }))

  const manifest: BlockManifest = {
    id: config.id,
    version: config.version,
    name: config.name,
    description: config.description,
    inputs: inputsArray,
    outputs: outputsArray,
    args: argsArray,
  }

  const factory = (): BlockModel => ({
    validate: config.validate
      ? (args, inputs) =>
          config.validate!(
            args as ResolvedArgs<TArgs>,
            inputs as { [K in keyof TInputs]: FrameSchema | null },
          )
      : undefined,

    outputSchema: config.outputSchema
      ? (inputs, args) =>
          config.outputSchema!(
            inputs as { [K in keyof TInputs]: FrameSchema | null },
            args as ResolvedArgs<TArgs>,
          )
      : undefined,

    run: (ctx) => config.run(ctx as BlockContext<ResolvedArgs<TArgs>>),
  })

  return { manifest, factory }
}
