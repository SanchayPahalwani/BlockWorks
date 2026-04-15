// @blockwork/sdk — Port definition types and builders

import type { ColumnSchema } from './schema.js'

/**
 * Defines a single input or output port on a block.
 *
 * - `schema: 'flexible'` — accepts any column layout
 * - `schema: ColumnSchema[]` — expects specific columns
 * - `schema: undefined` — no schema constraint specified
 */
export interface PortDef {
  /** Human-readable description of what this port carries */
  readonly description?: string
  /**
   * Expected column schema for data flowing through this port.
   * Use `'flexible'` to accept any schema, or provide an explicit column list.
   */
  readonly schema?: ColumnSchema[] | 'flexible'
}

/**
 * Builder functions for creating port definitions with a concise API.
 *
 * @example
 * ```ts
 * import { port } from '@blockwork/sdk'
 *
 * const inputs = {
 *   data: port.flexible('Any input data'),
 *   lookup: port.typed([{ name: 'id', dtype: 'Int64' }], 'Lookup table'),
 * }
 * ```
 */
export const port = {
  /** Create a port that accepts any column layout */
  flexible: (description?: string): PortDef =>
    ({ schema: 'flexible', description }) as const,

  /** Create a port that expects specific columns */
  typed: (columns: ColumnSchema[], description?: string): PortDef =>
    ({ schema: columns, description }) as const,
} as const
