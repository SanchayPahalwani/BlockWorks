// @blockwork/sdk — Error and status types

/**
 * A single validation error reported by a block's `validate()` function.
 */
export interface ValidationError {
  /** Name of the argument that failed validation, if applicable */
  readonly arg?: string
  /** Human-readable error message */
  readonly message: string
}

/**
 * Discriminated union describing the current execution status of a workflow node.
 *
 * UI components can switch on `status.state` for exhaustive rendering.
 */
export type NodeStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'running' }
  | {
      readonly state: 'completed'
      readonly durationMs: number
      readonly outputFrameIds: Record<string, string>
      readonly outputRowCounts: Record<string, number>
    }
  | {
      readonly state: 'error'
      readonly error: {
        readonly message: string
        readonly stack?: string
        readonly timestamp: number
      }
    }
  | { readonly state: 'blocked'; readonly blockedBy: string }
  | { readonly state: 'validationError'; readonly errors: ValidationError[] }
