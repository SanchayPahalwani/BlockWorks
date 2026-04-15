// @blockwork/sdk — Schema types for data frames

/**
 * Supported column data types.
 *
 * - `Int64`   — 64-bit signed integer
 * - `Float64` — 64-bit IEEE 754 floating-point
 * - `String`  — UTF-8 text
 * - `Bool`    — boolean true/false
 */
export type ColumnDType = 'Int64' | 'Float64' | 'String' | 'Bool'

/**
 * Describes a single column in a data frame.
 *
 * @example
 * ```ts
 * const col: ColumnSchema = { name: 'age', dtype: 'Int64' }
 * ```
 */
export interface ColumnSchema {
  /** Column name as it appears in the data */
  readonly name: string
  /** Data type of the column */
  readonly dtype: ColumnDType
}

/**
 * Describes the shape of a data frame — its columns and row count.
 */
export interface FrameSchema {
  /** Ordered list of columns in the frame */
  readonly columns: ColumnSchema[]
  /** Number of rows in the frame */
  readonly rowCount: number
}

/**
 * Map of input port names to their schemas.
 * A value of `null` means the port is connected but has no data yet.
 */
export type InputSchemaMap = Record<string, FrameSchema | null>
