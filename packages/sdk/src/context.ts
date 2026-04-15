// @blockwork/sdk — Block execution context types

import type { ColumnSchema, FrameSchema, InputSchemaMap } from './schema.js'

/**
 * An opaque handle to a data frame living in the engine.
 * Blocks receive these from `getInput()` and pass frame IDs to engine methods.
 */
export interface FrameRef {
  /** Unique identifier for this frame within the engine */
  readonly frameId: string
  /** Column layout of the frame at the time the reference was created */
  readonly columns: ColumnSchema[]
  /** Row count at the time the reference was created */
  readonly rowCount: number
}

/**
 * Low-level columnar data engine API.
 *
 * All methods are async because they cross the IPC boundary to the Rust engine
 * running in the Electron main process. Frame IDs are opaque strings — the
 * engine owns the memory and the SDK never touches raw buffers.
 */
export interface EngineAPI {
  /**
   * Load a CSV file into the engine and return its frame ID.
   * @param path — absolute path to the CSV file
   * @param maxRows — optional row limit (useful for previews)
   */
  loadCsv(path: string, maxRows?: number): Promise<string>

  /**
   * Filter rows by a column predicate and return a new frame ID.
   * @param op — comparison operator, e.g. `'eq'`, `'gt'`, `'contains'`
   */
  filter(frameId: string, column: string, op: string, value: string): Promise<string>

  /**
   * Aggregate rows and return a new frame ID.
   * @param groupBy — column names to group by
   * @param opsJson — JSON-encoded aggregation operations
   */
  aggregate(frameId: string, groupBy: string[], opsJson: string): Promise<string>

  /** Sort by a column and return a new frame ID */
  sort(frameId: string, column: string, ascending: boolean): Promise<string>

  /** Get the full schema (columns + row count) of a frame */
  schema(frameId: string): Promise<FrameSchema>

  /** Read all values from a single column */
  getColumnData(frameId: string, column: string): Promise<unknown[]>

  /** Get a paginated JSON representation of the frame */
  toJsonPage(frameId: string, offset: number, limit: number): Promise<string>

  /** List the column names of a frame */
  columnNames(frameId: string): Promise<string[]>

  /** Get the row count of a frame */
  rowCount(frameId: string): Promise<number>

  /** Release a frame's memory in the engine */
  dropFrame(frameId: string): Promise<void>
}

/**
 * Structured logger available to blocks at runtime.
 * Messages are forwarded to the host application's logging infrastructure.
 */
export interface Logger {
  info(msg: string): void
  warn(msg: string): void
  error(msg: string): void
}

/**
 * The context object passed to a block's `run()` function.
 *
 * `TArgs` is inferred from the block's arg definitions when using `defineBlock()`,
 * so `ctx.args.myArg` is fully typed without manual casting.
 *
 * @typeParam TArgs — resolved arg types (inferred by `defineBlock`)
 */
export interface BlockContext<TArgs = Record<string, unknown>> {
  /** Resolved argument values, fully typed when using `defineBlock()` */
  readonly args: TArgs
  /**
   * Get a reference to the data frame connected to the named input port.
   * Returns `null` if nothing is connected or the upstream hasn't produced data yet.
   */
  getInput(port: string): FrameRef | null
  /**
   * Assign a frame (by ID) to the named output port.
   * The runtime reads these after `run()` completes.
   */
  setOutput(port: string, frameId: string): void
  /** Schemas for all connected input ports */
  readonly inputSchemas: InputSchemaMap
  /** Low-level engine API for data manipulation */
  readonly engine: EngineAPI
  /** Structured logger */
  readonly log: Logger
}
