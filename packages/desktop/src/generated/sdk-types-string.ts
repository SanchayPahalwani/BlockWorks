export const SDK_TYPES_STRING = `
// === schema types ===
export type ColumnDType = 'Int64' | 'Float64' | 'String' | 'Bool'
export interface ColumnSchema { name: string; dtype: ColumnDType }
export interface FrameSchema { columns: ColumnSchema[]; rowCount: number }
export type InputSchemaMap = Record<string, FrameSchema | null>

// === port builders ===
// port.flexible(description?) — accepts any schema
// port.typed(columns, description?) — requires specific columns

// === input builders ===
// input.string({ label?, required?, default?, placeholder? })
// input.number({ label?, required?, default?, min?, max?, step? })
// input.boolean({ label?, default? })
// input.enum(['a','b','c'] as const, { label?, default? })
// input.file({ label?, filters? })
// input.columnSelect(sourcePortName, { label? }) — lets user pick a column from an input port

// === block context ===
export interface FrameRef { frameId: string; columns: ColumnSchema[]; rowCount: number }
export interface EngineAPI {
  loadCsv(path: string, maxRows?: number): Promise<string>
  filter(frameId: string, column: string, op: string, value: string): Promise<string>
  aggregate(frameId: string, groupBy: string[], opsJson: string): Promise<string>
  sort(frameId: string, column: string, ascending: boolean): Promise<string>
  schema(frameId: string): Promise<FrameSchema>
  rowCount(frameId: string): Promise<number>
  columnNames(frameId: string): Promise<string[]>
  getColumnData(frameId: string, column: string): Promise<unknown[]>
  dropFrame(frameId: string): Promise<void>
}
export interface Logger { info(msg: string): void; warn(msg: string): void; error(msg: string): void }
export interface BlockContext<TArgs = Record<string, unknown>> {
  args: TArgs
  getInput(port: string): FrameRef | null
  setOutput(port: string, frameId: string): void
  inputSchemas: InputSchemaMap
  engine: EngineAPI
  log: Logger
}

// === filter operators ===
// Supported op values: 'eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'

// === aggregate ops JSON shape ===
// opsJson is JSON.stringify of: [{ column: 'colName', func: 'Sum' | 'Mean' | 'Min' | 'Max' | 'Count' }, ...]

// === defineBlock shape ===
// defineBlock({ id, version, name, description, inputs, outputs, args, outputSchema?, validate?, run })
// returns { manifest, factory }
`
