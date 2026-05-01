// @blockwork/sdk — Argument definition types and builders

// ---------------------------------------------------------------------------
// Shared option types
// ---------------------------------------------------------------------------

/** Options common to all arg types */
interface BaseArgOpts {
  /** Human-readable label shown in the UI */
  readonly label?: string
  /** Longer description / tooltip text */
  readonly description?: string
  /** Whether the user must provide a value (default: false) */
  readonly required?: boolean
}

/** Options for string arguments */
export interface StringArgOpts extends BaseArgOpts {
  /** Default value when the user hasn't set one */
  readonly default?: string
  /** Placeholder text for the input field */
  readonly placeholder?: string
}

/** Options for number arguments */
export interface NumberArgOpts extends BaseArgOpts {
  /** Default value */
  readonly default?: number
  /** Minimum allowed value (inclusive) */
  readonly min?: number
  /** Maximum allowed value (inclusive) */
  readonly max?: number
  /** Step size for the input spinner */
  readonly step?: number
}

/** Options for boolean arguments */
export interface BooleanArgOpts extends BaseArgOpts {
  /** Default value */
  readonly default?: boolean
}

/** Options for enum arguments (excluding the `options` list itself) */
export interface EnumArgOpts extends BaseArgOpts {
  /** Default value — must be one of the allowed options */
  readonly default?: string
}

/** Options for file arguments */
export interface FileArgOpts extends BaseArgOpts {
  /** File-type filters shown in the open-file dialog */
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[]
}

/** Options for column-select arguments */
export interface ColumnSelectArgOpts extends BaseArgOpts {
  /** Default column name */
  readonly default?: string
}

// ---------------------------------------------------------------------------
// Individual arg-def interfaces
// ---------------------------------------------------------------------------

/**
 * A free-text string argument.
 */
export interface StringArgDef {
  readonly type: 'string'
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly default?: string
  readonly placeholder?: string
}

/**
 * A numeric argument.
 */
export interface NumberArgDef {
  readonly type: 'number'
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly default?: number
  readonly min?: number
  readonly max?: number
  readonly step?: number
}

/**
 * A boolean toggle argument.
 */
export interface BooleanArgDef {
  readonly type: 'boolean'
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly default?: boolean
}

/**
 * An argument constrained to a fixed set of string literals.
 *
 * The generic parameter `T` preserves the literal union so that
 * `ctx.args.myEnum` is typed as `'a' | 'b'` rather than `string`.
 */
export interface EnumArgDef<T extends string = string> {
  readonly type: 'enum'
  readonly options: readonly T[]
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly default?: T
}

/**
 * A file-path argument (the user picks a file via a dialog).
 */
export interface FileArgDef {
  readonly type: 'file'
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[]
}

/**
 * A column-select argument — lets the user pick a column from a specific input port.
 */
export interface ColumnSelectArgDef {
  readonly type: 'columnSelect'
  /** Name of the input port whose columns are shown for selection */
  readonly sourcePort: string
  readonly label?: string
  readonly description?: string
  readonly required?: boolean
  readonly default?: string
}

// ---------------------------------------------------------------------------
// Union type
// ---------------------------------------------------------------------------

/** Discriminated union of all argument definition types */
export type ArgDef =
  | StringArgDef
  | NumberArgDef
  | BooleanArgDef
  | EnumArgDef<string>
  | FileArgDef
  | ColumnSelectArgDef

// ---------------------------------------------------------------------------
// Builder functions
// ---------------------------------------------------------------------------

/**
 * Builder functions for creating argument definitions with a concise API.
 *
 * @example
 * ```ts
 * import { arg } from '@blockwork/sdk'
 *
 * const args = {
 *   name:     arg.string({ label: 'Name', required: true }),
 *   count:    arg.number({ min: 1, max: 100, default: 10 }),
 *   enabled:  arg.boolean({ default: true }),
 *   mode:     arg.enum(['fast', 'accurate'] as const, { label: 'Mode' }),
 *   file:     arg.file({ filters: [{ name: 'CSV', extensions: ['csv'] }] }),
 *   column:   arg.columnSelect('input', { label: 'Target column' }),
 * }
 * ```
 */
export const arg = {
  /** Create a free-text string argument */
  string: (opts?: StringArgOpts): StringArgDef =>
    ({ type: 'string' as const, ...opts }) as StringArgDef,

  /** Create a numeric argument */
  number: (opts?: NumberArgOpts): NumberArgDef =>
    ({ type: 'number' as const, ...opts }) as NumberArgDef,

  /** Create a boolean toggle argument */
  boolean: (opts?: BooleanArgOpts): BooleanArgDef =>
    ({ type: 'boolean' as const, ...opts }) as BooleanArgDef,

  /**
   * Create an enum argument constrained to the given literal options.
   *
   * Pass `as const` on the options array to preserve the literal union:
   * ```ts
   * arg.enum(['sum', 'mean', 'max'] as const)
   * // ctx.args.op is typed as 'sum' | 'mean' | 'max'
   * ```
   */
  enum: <T extends string>(options: readonly T[], opts?: EnumArgOpts): EnumArgDef<T> =>
    ({ type: 'enum' as const, options, ...opts }) as EnumArgDef<T>,

  /** Create a file-path argument */
  file: (opts?: FileArgOpts): FileArgDef =>
    ({ type: 'file' as const, ...opts }) as FileArgDef,

  /**
   * Create a column-select argument tied to a specific input port.
   *
   * @param sourcePort — name of the input port whose columns are shown
   */
  columnSelect: (sourcePort: string, opts?: ColumnSelectArgOpts): ColumnSelectArgDef =>
    ({ type: 'columnSelect' as const, sourcePort, ...opts }) as ColumnSelectArgDef,
} as const

/**
 * `input` is the preferred name for the arg builder. It replaces `arg`
 * going forward; `arg` is kept as a back-compat alias.
 *
 * @example
 * ```ts
 * import { input } from '@blockwork/sdk'
 *
 * const args = {
 *   threshold: input.number({ min: 0, default: 0.05 }),
 *   tissue:    input.enum(['blood', 'tumor', 'normal'] as const),
 * }
 * ```
 */
export const input = arg
