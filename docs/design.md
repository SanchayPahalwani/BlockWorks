# BlockWorks — Design Specification

## Purpose

BlockWorks is a typed SDK exploration: how clean can the surface for authoring data-pipeline blocks be when the type system carries the contract end-to-end, and what happens when you let an LLM author against that same surface. This document was written as a pre-implementation design pass and has been kept current with the code as the project evolved.

It covers: the SDK type-inference mechanics, the contract-first IPC boundary, the Rust columnar engine, the runtime scheduler and frame store, the AI block generator's prompt design, the Polars sidecar pattern for analytical-scale queries, and the testing strategy across all of these layers.

The project itself is a **reactive visual data pipeline builder** — a desktop app where users compose data transformations through a node-based canvas, powered by a Rust columnar engine and an AI block generator that proves the SDK types are LLM-friendly.

### Prior art / influences

The block-authoring surface was designed as a deliberate contrast to Platforma.bio's `@platforma-sdk/model` (the chainable `BlockModelV3` staged builder; Model/Workflow/UI sibling packages; axis-aware `PFrame`/`PColumn` primitives with lineage; Tengo as a sandboxable workflow DSL; the `block-tools` registry). BlockWorks collapses that surface to a single-object `defineBlock()` to probe how far one clean, LLM-legible declaration can go — accepting the trade-offs (no per-stage generic narrowing, no package-level isolation) on purpose. The README's *Prior Art* section tracks where each Platforma choice is the right one at production scale.

---

## 0. Coding & Design Paradigms

### Coding Paradigm

- **SDK**: Purely functional/declarative. No classes. `defineBlock()`, `input.*`, `port.*` are plain functions returning typed objects. Types + builder functions only.
- **Rust**: Struct + impl — Rust's natural paradigm. `Engine` is a struct with `#[napi]` methods.
- **Runtime**: Factory functions — `createRegistry()`, `createScheduler()`, `createExecutor()`, `createFrameStore()`, `createSchemaGraph()`. Internal state is closure-captured. No classes.
- **Vue**: Composition API exclusively. Pinia composition stores (setup syntax). `<script setup>` for all components. Composables for shared logic. No Options API, no mixins.
- **General**: Functions over classes. Composition over inheritance. Explicit dependencies (pass as args, no singletons). Immutable updates where practical. TypeScript strict mode, no `any`. Barrel exports via `index.ts`.

### Design Paradigms

**1. Contract-First / Type-Driven Design** — Types designed BEFORE implementations. `BlockworkIPC` defined in SDK → preload and main process implement it. `EngineAPI` defined in SDK → Rust engine wrapped to match. `BlockModel` defined → blocks implement via `defineBlock()`. The SDK package has zero runtime dependencies — pure types and builder functions.

**2. Ports & Adapters (Hexagonal Architecture)** — SDK defines ports (interfaces), implementations are swappable adapters:
- `EngineAPI` → napi-rs Rust Engine (production) / MockEngine (testing)
- `BlockworkIPC` → Electron IPC bridge (production) / could be Tauri (future)
- `BlockModel` → built-in blocks / AI-generated blocks / community blocks (future)

**3. Unidirectional Data Flow** — Vue Store → IPC sync → Main Process → executes → IPC events → Vue Store → Vue reactivity. Renderer never calls engine directly. Main process never reads renderer state. Status updates flow as events, not request-response.

**4. Plugin Architecture** — Blocks are self-describing plugins. `defineBlock()` produces manifest + factory. Built-in, scaffolded, and AI-generated blocks all enter through `registry.register()`. Runtime extensibility via `registerDynamic`.

**5. Reactive Event-Driven (Vue layer)** — Pinia stores as reactive sources. Composables subscribe to IPC events and push into stores. Components react via computed/watchers. No polling.

**Not using:** No inheritance/OOP hierarchies (interface implementation, not class extension). No DI containers (explicit argument passing). No MVC/MVVM (reactive stores + composables + components). No microservices patterns.

---

## 1. SDK Type System (`@blockwork/sdk`)

The centerpiece of the project. Every other layer exists to serve these types.

### 1.1 `defineBlock()` API

A single function that combines manifest + model into one declaration with full type inference:

```typescript
import { defineBlock, input, port } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/filter-transform',
  version: '0.1.0',
  name: 'Filter',
  description: 'Filter rows based on a condition',

  inputs: {
    data: port.flexible('Input data'),
  },

  outputs: {
    filtered: port.flexible('Filtered rows'),
  },

  args: {
    column:   input.columnSelect('data', { label: 'Column' }),
    operator: input.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'], { label: 'Operator', default: 'eq' }),
    value:    input.string({ label: 'Value' }),
  },

  outputSchema(inputs) {
    if (!inputs.data) return { filtered: null }
    return { filtered: { columns: inputs.data.columns, rowCount: 0 } }
  },

  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.data) errors.push({ message: 'Connect input data' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    return errors
  },

  async run(ctx) {
    const input = ctx.getInput('data')
    if (!input) return
    const frameId = await ctx.engine.filter(
      input.frameId, ctx.args.column, ctx.args.operator, ctx.args.value
    )
    ctx.setOutput('filtered', frameId)
  },
})
```

### 1.2 Type inference mechanics

The generic signature:

```typescript
function defineBlock<
  TInputs extends PortMap,
  TOutputs extends PortMap,
  TArgs extends ArgMap,
>(config: BlockConfig<TInputs, TOutputs, TArgs>): BlockDefinition<TInputs, TOutputs, TArgs>
```

- `TArgs` inferred from `args` object — `input.enum(['eq','gt'])` produces type `'eq' | 'gt'`
- `ctx.args` typed as `ResolvedArgs<TArgs>` — maps each arg def to its runtime type
- `ctx.getInput()` constrained to keys of `TInputs`
- `ctx.setOutput()` constrained to keys of `TOutputs`
- `outputSchema()` receives `Record<keyof TInputs, FrameSchema | null>`, must return `Record<keyof TOutputs, FrameSchema | null>`

If a block compiles, port names and arg types are correct by construction.

### 1.3 `defineBlock()` internal conversion

`defineBlock()` converts record-style args/ports to array-style for `BlockManifest`:

```
{ column: input.columnSelect('data'), operator: input.enum(['eq', 'gt']) }
  → [{ name: 'column', type: 'column-select', sourcePort: 'data' },
     { name: 'operator', type: 'enum', options: ['eq', 'gt'] }]
```

The object key becomes the `name` field. Same conversion for inputs and outputs.

### 1.4 Port and input builders

```typescript
export const port = {
  flexible: (description?: string): PortDef => ({ schema: 'flexible', description }),
  typed: (columns: ColumnSchema[], description?: string): PortDef => ({ schema: columns, description }),
}

export const input = {
  string:       (opts?) => ({ type: 'string' as const, ...opts }),
  number:       (opts?) => ({ type: 'number' as const, ...opts }),
  boolean:      (opts?) => ({ type: 'boolean' as const, ...opts }),
  enum:         <T extends string>(options: readonly T[], opts?) => ({ type: 'enum' as const, options, ...opts }),
  file:         (opts?) => ({ type: 'file' as const, ...opts }),
  columnSelect: (sourcePort: string, opts?) => ({ type: 'column-select' as const, sourcePort, ...opts }),
}
```

Each input builder returns a specifically tagged type so `ResolvedArgs` conditional types can map them to runtime types.

### 1.5 BlockContext

```typescript
interface BlockContext<TArgs> {
  args: TArgs
  getInput(port: string): FrameRef | null   // constrained by TInputs
  setOutput(port: string, frameId: string): void  // constrained by TOutputs
  inputSchemas: InputSchemaMap
  engine: EngineAPI
  log: Logger
}
```

No capability abstraction in v1. Just `ctx.engine`. Extensibility is inherent in the interface design — adding `ctx.http` or `ctx.fs` later doesn't break existing blocks.

### 1.6 Core SDK types

- **`ColumnSchema`**: `{ name: string, dtype: 'Int64' | 'Float64' | 'String' | 'Bool' }`
- **`FrameSchema`**: `{ columns: ColumnSchema[], rowCount: number }`
- **`InputSchemaMap`**: `Record<string, FrameSchema | null>`
- **`FrameRef`**: `{ frameId: string, columns: ColumnSchema[], rowCount: number }`
- **`ValidationError`**: `{ arg?: string, message: string }`
- **`NodeStatus`**: 6-state discriminated union: idle, running, completed (with `outputFrameIds`), error (with message/stack/timestamp), blocked (with `blockedBy`), validationError (with errors array)
- **`BlockManifest`**: `{ id, version, name, description, inputs: PortDef[], outputs: PortDef[], args: ArgDef[] }`
- **`BlockModel`**: `{ validate?, outputSchema?, run }` — the runtime interface extracted from `defineBlock` config
- **`BlockFactory`**: `() => BlockModel`
- **`BlockDefinition`**: `{ manifest: BlockManifest, factory: BlockFactory }` — output of `defineBlock()`
- **`Workflow`**: `{ id, name, nodes: WorkflowNode[], connections: Connection[] }`
- **`WorkflowNode`**: `{ instanceId, blockId, args, position: {x, y} }`
- **`Connection`**: `{ id, from: {nodeId, port}, to: {nodeId, port} }`
- **`EngineAPI`**: async interface matching napi Engine surface (loadCsv, schema, filter, aggregate, sort, toJsonPage, getColumnData, columnNames, rowCount, dropFrame)

### 1.7 BlockworkIPC — typed IPC contract

```typescript
export interface BlockworkIPC {
  engine: {
    loadCsv(path: string, maxRows?: number): Promise<string>
    schema(frameId: string): Promise<FrameSchema>
    filter(frameId: string, column: string, op: string, value: string): Promise<string>
    aggregate(frameId: string, groupBy: string[], opsJson: string): Promise<string>
    sort(frameId: string, column: string, ascending: boolean): Promise<string>
    toJsonPage(frameId: string, offset: number, limit: number): Promise<string>
    getColumnData(frameId: string, column: string): Promise<unknown[]>
    columnNames(frameId: string): Promise<string[]>
    rowCount(frameId: string): Promise<number>
    dropFrame(frameId: string): Promise<void>
  }
  workflow: {
    sync(workflow: Workflow): Promise<void>
    invalidateAndExecute(nodeId: string): Promise<void>
    executeAll(): Promise<void>
    getAvailableColumns(nodeId: string, port: string): Promise<ColumnSchema[]>
    saveWorkflow(path: string): Promise<void>
    loadWorkflow(path: string): Promise<Workflow>
    onNodeStatus(cb: (event: { nodeId: string; status: NodeStatus }) => void): () => void
    onSchemasUpdated(cb: (schemas: Record<string, Record<string, FrameSchema | null>>) => void): () => void
    onExecutionDone(cb: () => void): () => void
  }
  registry: {
    listBlocks(): Promise<BlockManifest[]>
    registerDynamic(manifest: BlockManifest, code: string): Promise<void>
  }
  ai: {
    generateBlock(description: string, name: string | undefined, apiKey: string): Promise<{ manifest: BlockManifest; code: string }>
  }
  fs: {
    selectFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
    selectSaveFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
  }
}
```

Single typed interface. Preload implements this shape via contextBridge. Main process registers handlers matching every method. `env.d.ts` declares `window.blockwork: BlockworkIPC` for full renderer autocomplete.

---

## 2. Rust Data Engine (`@blockwork/data-engine`)

Functional and correct, not over-engineered. Exists to serve the TypeScript SDK.

### 2.1 Data model

- **DataType** enum: Int64, Float64, String, Bool (exposed via `#[napi(string_enum)]`)
- **ColumnStorage** (internal): `Int64(Vec<i64>)`, `Float64(Vec<f64>)`, `Str(Vec<String>)`, `Bool(Vec<bool>)`
- **Column**: name + dtype + storage. Typed getters: `get_f64`, `get_i64`, `get_str`, `get_bool`, `get_string_repr`
- **Frame**: `Vec<Column>` + row_count. Methods: `get_column`, `column_names`, `select_rows`, `add_column`
- **Engine** (napi-exposed): `DashMap<String, Frame>` + `AtomicU64` counter

### 2.2 Operations

- **CSV loading** (`load_csv`): Two-pass type inference. Sample 100 rows: try i64 → f64 → bool → string. Full read with inferred types. Defaults on parse failure (0, 0.0, false, "").
- **Filter** (`filter`): `FilterOp` enum (Eq, Neq, Gt, Lt, Gte, Lte, Contains, StartsWith). Parse value to match column type, collect matching indices, return `frame.select_rows(&indices)`.
- **Aggregate** (`aggregate`): `AggFunc` enum (Sum, Mean, Min, Max, Count). Group by string keys via `HashMap<Vec<String>, Vec<usize>>`. Output: group columns (String) + result columns (Float64).
- **Sort** (`sort`): Sort frame rows by a single column, ascending or descending. Returns new frame with reordered rows.

### 2.3 napi surface

```
Engine::new() → Engine
Engine::load_csv(path, max_rows?) → frame_id: String
Engine::schema(frame_id) → JSON { columns: [{name, dtype}], rowCount }
Engine::filter(frame_id, column, op, value) → frame_id: String
Engine::aggregate(frame_id, group_by: Vec<String>, ops_json: String) → frame_id: String
Engine::sort(frame_id, column, ascending: bool) → frame_id: String
Engine::to_json_page(frame_id, offset, limit) → JSON string
Engine::get_column_data(frame_id, column) → JSON array
Engine::column_names(frame_id) → Vec<String>
Engine::row_count(frame_id) → u32
Engine::drop_frame(frame_id) → ()
```

### 2.4 Error handling

`EngineError` enum: ColumnNotFound, FrameNotFound, TypeMismatch, CsvError, InvalidOperation. Implements `From<EngineError> for napi::Error`.

### 2.5 Datasets

- **`fixtures/sales.csv`** (10 rows): date, product, region, quantity, price. Used in integration tests — predictable values for assertions.
- **`fixtures/sales_large.csv`** (100K rows): generated programmatically. Used in performance benchmark.
- **`fixtures/startups.csv`** (~200 rows): company, sector, stage, funding_m, valuation_m, employees, founded_year, hq_country. The demo dataset — ships with the app.

---

## 3. Runtime (`@blockwork/runtime`)

Orchestrates block execution. Depends on `@blockwork/sdk`. Does not know about `defineBlock()` — works with `BlockModel` and `BlockDefinition`.

### 3.1 BlockRegistry

```
register(definition: BlockDefinition): void
  — validates manifest has id/name, factory produces object with run method
  — stores manifest and factory keyed by block id

instantiate(blockId: string): BlockModel
  — calls factory, returns fresh model instance

listBlocks(): BlockManifest[]
  — all registered manifests

getManifest(blockId: string): BlockManifest | undefined
```

Takes `BlockDefinition` (output of `defineBlock()`) — single arg, not separate manifest + factory.

### 3.2 FrameStore

Maps `"nodeId:port"` → `FrameRef`.

```
set(nodeId, port, frameId, engine): Promise<void>
  — drops old frame at same key if different frameId
  — fetches schema from engine, stores FrameRef

get(nodeId, port): FrameRef | null

getNodeOutputs(nodeId): Record<string, FrameRef>

dropNode(nodeId, engine): Promise<void>
  — drops all frames for this node

clear(engine): Promise<void>
  — drops all frames
```

Deterministic cleanup: old frames dropped on re-execution, preventing memory leaks.

### 3.3 Scheduler

Builds adjacency graph from `Workflow.connections`.

```
rebuild(workflow: Workflow): void
  — rebuilds forward + reverse adjacency maps

invalidate(nodeId: string): void
  — BFS forward, marks node + all descendants dirty

getExecutionPlan(): ExecutionPlan
  — Kahn's algorithm on dirty nodes only
  — groups into levels: { levels: string[][] }
  — clears dirty set

getDescendants(nodeId: string): string[]
  — exposed for Executor's blocked-node BFS

validateConnection(from: string, to: string): boolean
  — cycle detection via DFS reachability
  — rejects if connecting would create a cycle
```

### 3.4 SchemaGraph

Pre-execution schema propagation.

```
propagate(fromNodeId: string): Map<string, Record<string, FrameSchema | null>>
  — walks DAG forward from node in topo order
  — calls outputSchema() on each block with current InputSchemaMap
  — stores results

getAvailableColumns(nodeId: string, inputPort: string): ColumnSchema[]
  — finds connection going TO nodeId:inputPort
  — returns upstream output schema's columns
```

Schema propagation for source blocks: `outputSchema()` returns null (can't know CSV schema pre-execution). Actual schema populated in FrameStore after source block executes. SchemaGraph then propagates FROM stored schema to downstream blocks.

### 3.5 Executor

```
executePlan(plan: ExecutionPlan, onStatus: (nodeId, status: NodeStatus) => void): Promise<Map<string, NodeStatus>>
```

For each level, executes nodes within the level using `Promise.all()`:
1. Emit `{ state: 'running' }`
2. Call `validate()` — if errors → emit `validationError`, mark descendants `blocked` via Scheduler.getDescendants()
3. Build `BlockContext` with typed args, engine, input refs from FrameStore
4. Call `run()` — success → emit `completed` with durationMs + outputFrameIds. Failure → emit `error`, mark descendants `blocked`.

---

## 3A. Polars Integration (sidecar store + prefix dispatch)

The custom Rust engine handles the visual-pipeline use case to ~100K rows. For analytical queries at scale, BlockWorks ships three Polars-backed blocks (`polars-parquet-load`, `polars-filter`, `polars-aggregate`) and a standalone benchmark package that runs three story-driven queries against 50M rows of synthetic single-cell expression data.

The integration uses a **sidecar store + prefix-dispatch** pattern that adds Polars to the runtime without changing the SDK contract:

- **PolarsStore** — a process-singleton `Map<string, LazyFrame>` in the runtime, keyed by `polars:<uuid>` IDs. Schema introspection uses `lf.fetchSync(0)` (short-circuited by the Polars optimizer for Parquet scans, so effectively free). Real row counts via `lf.select(pl.len()).collect()`.

- **EngineAdapter wrapper** — wraps the desktop's async `EngineAPI` so frame IDs prefixed `polars:` route to PolarsStore for `schema()` / `dropFrame()` / `rowCount()` / `toJsonPage()`; plain IDs pass through to the Rust engine unchanged.

- **Boundary materialization** — the terminal block (`polars-aggregate`) calls `lf.collect()`, writes a temp CSV, and hands off to `engine.loadCsv()`. From there, the existing Sort and OutputPanel blocks consume Polars-derived output without modification.

What this proves about the SDK design: a new engine slotted in via a prefix convention and ~80 lines of runtime glue, without a port-type explosion. The rest of the runtime (FrameStore, executor, IPC layer) stays oblivious to the new engine. That is the SDK signal — composition over modification at the contract boundary.

The 50M-row benchmark (Q1 highly-variable genes, Q2 differential expression, Q3 top-N per cell) lives in `packages/polars-benchmark/` and reproduces with `pnpm gen:cells -- --rows 50000000 --seed 42 && pnpm bench:polars -- --rows 50000000 --runs 5` (the `gen:cells` script raises Node's heap to 8 GB; without it, V8 OOMs at 50M rows). Numbers in the README.

---

## 4. Electron Desktop Shell (`@blockwork/desktop`)

### 4.1 IPC bridge (`electron/ipc.ts`)

`setupIpc(mainWindow: BrowserWindow)`:
- Instantiate Engine, BlockRegistry, FrameStore
- Build EngineAPI wrapper delegating to native Engine
- Register built-in blocks
- Register `ipcMain.handle` for every method in `BlockworkIPC`:
  - Engine ops: thin delegation to Rust Engine
  - Workflow ops: sync stores workflow, invalidateAndExecute creates Scheduler → SchemaGraph → Executor chain, sends status/schema/done events to renderer
  - Registry ops: listBlocks returns manifests, registerDynamic evaluates code via `new Function` with SDK helpers as arguments
  - AI ops: generateBlock makes Claude API call from Node.js (CORS-free)
  - FS ops: Electron dialog for file selection
- Events to renderer via `mainWindow.webContents.send()`: `workflow:nodeStatus`, `workflow:schemasUpdated`, `workflow:executionDone`

### 4.2 Preload (`electron/preload.ts`)

`contextBridge.exposeInMainWorld('blockwork', { ... })` matching BlockworkIPC shape. Maps each method to `ipcRenderer.invoke('channel', ...args)`. Event listeners use `ipcRenderer.on` and return cleanup functions.

### 4.3 Type declaration (`src/env.d.ts`)

```typescript
declare global {
  interface Window {
    blockwork: import('@blockwork/sdk').BlockworkIPC
  }
}
```

### 4.4 Vue 3 application

**Stores (Pinia composition API):**

- `useWorkflowStore`: nodes, connections, nodeStatuses (Map), outputSchemas (Map), selectedNodeId. Actions: addNode (nanoid for instanceId), removeNode (+ connections), updateArgs, addConnection (with cycle detection via Scheduler.validateConnection), removeConnection, selectNode, setNodeStatus, setOutputSchemas, toWorkflow().
- `useEngineStore`: currentOutput (schema + rows + pagination info). Actions: fetchOutputPage(frameId, offset, limit), clear().

**Composables:**

- `useWorkflowSync`: The unidirectional loop. (1) Watch store → debounced 100ms → IPC sync. (2) Watch arg changes → debounced 300ms → invalidateAndExecute. (3) Receive nodeStatus/schemasUpdated/executionDone events → update store. (4) On executionDone, refresh output for selected node. Cleanup in onUnmounted.
- `useBlockManifests`: Fetch manifests once from registry, cache in reactive `Map<string, BlockManifest>`. Provides `getManifest(blockId)`.
- `useAIBlockGenerator`: Builds prompt with SDK types, calls `window.blockwork.ai.generateBlock()`, parses response.

**Components:**

| Component | Purpose |
|-----------|---------|
| `App.vue` | CSS grid: sidebar (220px), top bar (32px), canvas, output panel (240px). TopBar spans full width. |
| `TopBar.vue` | "Blockwork" logo, workflow name, Save/Open buttons. Background var(--bg-secondary). |
| `BlockPalette.vue` | Block list from registry. "Generate Block" button at top. Cards with name + description. |
| `BlockCanvas.vue` | Vue Flow with custom `blockNode` type. Dark dot background. Smooth step edges, var(--accent) color. @connect, @nodeClick, @nodeDragStop handlers. |
| `BlockNode.vue` | Header: block name + status dot (gray/blue-pulse/green/red). Body: ArgRenderer. Footer: error message if error state. Input handles left, output handles right. 220px width, var(--bg-secondary) background. Selected: accent border + box-shadow. |
| `ArgRenderer.vue` | Renders per ArgDef type: string→text input, number→number input, boolean→checkbox, enum→select, file→button+dialog, column-select→select populated from upstream schema. 12px controls, compact for 220px node. |
| `OutputPanel.vue` | Data table for selected node's output. Sticky header with dtype badges (Int64=blue, Float64=green, String=orange, Bool=purple). Monospace data cells, right-aligned numbers. Pagination. States: no selection, no output, error. |
| `AIBlockGenerator.vue` | Modal: description textarea, block name input, API key input (persisted via electron-store), "Generate" button, loading state, code preview, "Add to Canvas"/"Regenerate"/"Cancel" buttons. "Try Demo Blocks" button for pre-baked fixtures. |

**Error states across components:**
- Validation errors: red status dot, error in node footer, red border
- Execution failure: same visual, output panel shows error + stack trace
- AI generation failure: modal shows error, allows retry
- Blocked nodes: dimmed/gray, tooltip "Blocked by [node name]"

### 4.5 Dark theme (`src/styles/theme.css`)

CSS variables, dark from the start:

```css
--bg-primary: #0f1117;
--bg-secondary: #161922;
--bg-tertiary: #1c1f2e;
--bg-surface: #21253a;
--accent: #4a90d9;
--accent-hover: #5ba0e9;
--accent-danger: #e94560;
--accent-success: #2ecc71;
--accent-warning: #f39c12;
--text-primary: #e0e0e0;
--text-secondary: #8892a4;
--text-muted: #555e70;
--border: #2a2e3e;
--font-mono: 'SF Mono', 'Fira Code', 'Consolas', monospace;
--node-width: 220px;
```

### 4.6 Workflow persistence

Save/load `.blockwork` JSON files: `{ "version": "1.0", "workflow": {...} }`. TopBar buttons + Ctrl+S / Ctrl+O. Version field for future migration.

---

## 5. AI Block Generator

### 5.1 Generation flow

1. User clicks "Generate Block" in palette → modal opens
2. Types description + optional name. API key input (persisted in electron-store).
3. "Generate" → IPC `ai:generateBlock` → main process calls Claude API
4. Response parsed → manifest + code shown in code preview
5. "Add to Canvas" → `registry:registerDynamic` → palette refreshes

### 5.2 Prompt design

System prompt includes full SDK type contents (schema.ts, context.ts, block.ts, args.ts, ports.ts):

```
You are a code generator for the Blockwork SDK.
Generate a block using the defineBlock() API.

<sdk-types>
{concatenated SDK source files}
</sdk-types>

RULES:
- Use defineBlock() with arg/port builders
- Use ctx.engine methods for all data operations (filter, aggregate, sort, loadCsv)
- Call ctx.setOutput() with the result frameId
- Assign the result of defineBlock() to a variable called "block": const block = defineBlock({...})
- Only use EngineAPI methods — no raw data manipulation
- Do NOT use import/export/require — defineBlock, arg, and port are provided as globals

Respond with JSON: { "manifest": {...}, "code": "..." }
The "code" field should contain the full block definition as a string.
The "manifest" field should match the manifest that defineBlock() would extract.
```

Model: `claude-sonnet-4-20250514`, max_tokens: 2000.

### 5.3 Dynamic registration

```typescript
// In registry:registerDynamic handler
const factory = new Function('defineBlock', 'arg', 'port', `
  ${code}
  return typeof block !== 'undefined' ? block : null;
`)(defineBlock, arg, port)
```

Generated code uses `defineBlock()` directly — same API as built-in blocks. `new Function` receives SDK helpers as arguments, so generated code doesn't need imports. No `require` access, though not fully sandboxed (acknowledged trade-off — sandboxing in "What I'd Build Next").

### 5.4 Pre-baked demo blocks

Three fixtures in `src/fixtures/ai-demo-blocks/`, each with `{ description, manifest, code }`:

1. **"High Value Filter"** — filters rows where a numeric column exceeds a threshold. Simple: one input, one output, two args (columnSelect + number).
2. **"Region Summary"** — aggregates by a categorical column, computes count + sum + mean. Medium: uses aggregate with multiple ops.
3. **"Multi-Column Statistics"** — computes min, max, mean across a selected numeric column. Medium-complex: multiple aggregation ops, descriptive output columns.

"Try Demo Blocks" button in the AI modal loads these without API key.

---

## 6. Built-in Blocks

Four blocks, each a single file using `defineBlock()`:

### 6.1 File Loader (`blocks/file-loader/index.ts`)

- Inputs: none
- Outputs: `data` (flexible)
- Args: `filePath` (file), `maxRows` (number)
- `outputSchema`: returns `{ data: null }` — can't know CSV schema pre-execution
- `validate`: checks filePath is set
- `run`: calls `ctx.engine.loadCsv(filePath, maxRows)`, `ctx.setOutput('data', frameId)`

### 6.2 Filter (`blocks/filter-transform/index.ts`)

- Inputs: `data` (flexible)
- Outputs: `filtered` (flexible)
- Args: `column` (columnSelect from 'data'), `operator` (enum: eq/neq/gt/lt/gte/lte/contains/startsWith), `value` (string)
- `outputSchema`: passes through input schema (same columns, rowCount 0)
- `validate`: checks input connected, column and value set
- `run`: calls `ctx.engine.filter(...)`, `ctx.setOutput('filtered', frameId)`

### 6.3 Sort (`blocks/sort/index.ts`)

- Inputs: `data` (flexible)
- Outputs: `sorted` (flexible)
- Args: `column` (columnSelect from 'data'), `ascending` (boolean, default true)
- `outputSchema`: passes through input schema
- `validate`: checks input connected, column set
- `run`: calls `ctx.engine.sort(...)`, `ctx.setOutput('sorted', frameId)`

### 6.4 Statistics (`blocks/statistics/index.ts`)

- Inputs: `data` (flexible)
- Outputs: `stats` (flexible)
- Args: `groupBy` (columnSelect from 'data'), `column` (columnSelect from 'data'), `function` (enum: Sum/Mean/Min/Max/Count)
- `outputSchema`: computes from groupBy + function + column name
- `validate`: checks input connected, column and function set
- `run`: calls `ctx.engine.aggregate(...)`, `ctx.setOutput('stats', frameId)`

### 6.5 CLI Scaffolder (`packages/cli/`)

`blockwork create <name>` generates a single `blocks/<name>/index.ts` with a `defineBlock()` skeleton. One file, helpful comments, imports from `@blockwork/sdk`. Lower priority — implement after core is working.

---

## 7. Testing Strategy

### 7.1 Rust unit tests (`cargo test`)

- Column: create each type, verify typed getters
- Frame: multi-column frame, select_rows, add_column, column_names
- CSV loading: temp CSV with mixed types, verify type inference
- Filter: numeric gt/lt, string contains, bool eq
- Aggregate: group-by Sum/Mean/Count, no-group-by
- Sort: numeric ascending/descending, string alphabetical

### 7.2 TypeScript engine integration tests (`packages/data-engine/__test__/`)

Vitest, real napi addon, `sales.csv` fixture:
- Load CSV, verify schema
- Filter numeric column, verify row count
- Aggregate with group by, verify output
- Sort by column, verify order
- Pagination: page(0,5) and page(5,5)
- Drop frame, verify schema throws

### 7.3 SDK contract + type tests (`packages/sdk/__test__/`)

**Contract tests** (vitest):
- `defineBlock()` produces valid BlockDefinition with manifest + factory
- Factory returns object with run method
- outputSchema receives correct InputSchemaMap shape
- NodeStatus completed includes outputFrameIds
- BlockworkIPC contract is self-consistent

**Type-level tests** (`tsc --noEmit`):
- Arg inference: `input.enum(['a','b'])` → resolved as `'a' | 'b'`
- ResolvedArgs maps correctly for all arg types
- BlockworkIPC.engine has all required methods
- EngineAPI matches BlockworkIPC.engine
- NodeStatus union is complete (6 states)

### 7.4 Runtime unit tests (`packages/runtime/__test__/`)

MockEngine (no Rust dependency):
- Registry: rejects missing id, rejects factory without run
- Scheduler: A→B→C → 3 levels, A→C + B→C → [[A,B],[C]]
- Scheduler: invalidate cascades downstream
- Scheduler: cycle detection rejects circular connections
- Executor: 2-node pipeline, completed with outputFrameIds
- Executor: validation errors → validationError, downstream blocked
- Executor: Promise.all within levels

### 7.5 Integration tests (`packages/runtime/__test__/integration.spec.ts`)

Real Engine + real blocks:
1. Full pipeline: load sales.csv → filter Europe → aggregate Sum price by product → verify numeric output
2. Validation errors: filter without column → validationError, downstream → blocked
3. Schema propagation: after File Loader executes, getAvailableColumns returns CSV columns
4. Re-execution: change filter value → only filter + downstream re-run
5. FrameStore cleanup: re-execute → old frameId dropped
6. Empty pipeline: no nodes → no errors

### 7.6 Performance benchmark (`packages/data-engine/__test__/benchmark.spec.ts`)

Generate 100K row CSV. Time: load, filter, aggregate, sort. Assert under thresholds. Numbers cited in README.

### 7.7 Commands

```
pnpm test          # turbo runs all suites
pnpm test:types    # SDK type-level checks
cargo test         # Rust unit tests
```

---

## 8. README Structure

### 8.1 One-liner + GIF

Screenshot or GIF of demo workflow: startup data flowing through pipeline.

### 8.2 The SDK (lead section)

Claim: "A new block is 25 lines of TypeScript." Show complete Filter block. Explain type inference, column-select, schema propagation.

### 8.3 Design Decisions and Trade-offs

Four decisions with what-we-chose / what-we-gave-up / why-it's-worth-it:

1. **`defineBlock()` — compile-time guarantees over runtime flexibility.** Single generic scope enables TypeScript to infer arg types and flow them to `ctx.args`. Trade-off: can't dynamically modify manifests at runtime or share manifests across implementations.

2. **Schema propagation before execution — UX-driven architecture.** `outputSchema()` predicts output shape without touching data, enabling column-select dropdowns before pipeline runs. Trade-off: block authors must predict output schema; blocks where output depends on data content return null.

3. **Single typed IPC interface — rigidity at the contract boundary.** `BlockworkIPC` is one interface shared between preload and main. Trade-off: can't add ad-hoc IPC calls without touching the SDK package. Worth it because IPC is the API boundary.

4. **Rust holds data, TypeScript holds IDs — scaling architecture over simplicity.** Every data access goes through IPC serialization. Trade-off: overhead for small datasets. Worth it because architecture scales to 100K+ rows, IPC boundary enforces separation, and frame lifecycle is deterministic.

### 8.4 AI Block Generator

The "aha" section. SDK types as LLM context → generated blocks work immediately. Proof that the types are machine-readable.

### 8.5 Architecture diagram

ASCII: Renderer (Vue 3) → IPC (contextBridge) → Main Process (Scheduler, Executor, Registry) → Rust Engine (napi-rs).

### 8.6 Performance

100K row benchmark numbers.

### 8.7 What I'd Build Next

Problem statements with proposed approaches:
- Block marketplace — versioned manifests, dependency resolution
- Schema evolution — migration paths when upstream changes
- Capability system — `ctx.http`, `ctx.fs` as registered capabilities
- Execution sandboxing — isolated context for community blocks
- Column arithmetic — `addComputedColumn(frameId, expression)`
- Streaming execution — row-batch streaming for files larger than memory

### 8.8 Tech Stack + Running Locally + Project Structure

| Layer | Technology |
|-------|-----------|
| Data Engine | Rust + napi-rs |
| SDK | TypeScript |
| Runtime | TypeScript |
| Desktop | Electron + Vue 3 |
| Canvas | Vue Flow |
| Build | pnpm + Turborepo + electron-vite |

Setup: `pnpm install && pnpm build && pnpm dev:desktop`

---

## 9. Demo Assets

- **`fixtures/startups.csv`** (~200 rows): demo dataset with startup metrics
- **`fixtures/sales.csv`** (10 rows): integration test fixture
- **`demo.blockwork`**: pre-built workflow that loads startups.csv → Filter (stage >= Series B) → Statistics (avg valuation by sector) → Sort (by highest)
- **3 pre-baked AI demo blocks**: High Value Filter, Region Summary, Multi-Column Statistics

---

## 10. Build & Integration Details

### 10.1 Package dependency graph

```
@blockwork/sdk          → (no dependencies — pure types)
@blockwork/data-engine  → (no TS package deps — Rust + napi-rs)
@blockwork/runtime      → @blockwork/sdk
@blockwork/cli          → @blockwork/sdk
@blockwork/file-loader  → @blockwork/sdk
@blockwork/filter-transform → @blockwork/sdk
@blockwork/sort         → @blockwork/sdk
@blockwork/statistics   → @blockwork/sdk
@blockwork/desktop      → @blockwork/sdk, @blockwork/runtime, @blockwork/data-engine,
                           @blockwork/file-loader, @blockwork/filter-transform,
                           @blockwork/sort, @blockwork/statistics
```

Build order via Turborepo `dependsOn: ["^build"]`:
1. `sdk` + `data-engine` (parallel, no deps)
2. `runtime` + `cli` + all blocks (parallel, depend on sdk)
3. `desktop` (depends on everything)

### 10.2 Monorepo workspace config

`pnpm-workspace.yaml`:
```yaml
packages:
  - "packages/*"
  - "blocks/*"
```

Each block directory has a `package.json`:
```json
{
  "name": "@blockwork/file-loader",
  "version": "0.1.0",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": { "build": "tsc" },
  "dependencies": { "@blockwork/sdk": "workspace:*" }
}
```

### 10.3 Block loading mechanism

**Static imports** in `electron/ipc.ts`. Each block exports its `defineBlock()` result as default:

```typescript
import fileLoader from '@blockwork/file-loader'
import filterTransform from '@blockwork/filter-transform'
import sort from '@blockwork/sort'
import statistics from '@blockwork/statistics'

// In setupIpc:
registry.register(fileLoader)
registry.register(filterTransform)
registry.register(sort)
registry.register(statistics)
```

Blocks are workspace dependencies of `@blockwork/desktop`. No dynamic discovery for v1.

### 10.4 SDK type embedding for AI prompt

**Build-time constant.** A Vite plugin or prebuild script reads SDK source files and generates a TypeScript constant:

```typescript
// Generated file: src/generated/sdk-types-string.ts
export const SDK_TYPES_STRING = `
// schema.ts
export interface ColumnSchema { ... }
...
`
```

This runs during `pnpm build` for the desktop package. The AI composable imports this constant. Types are always in sync with actual SDK — no manual maintenance.

### 10.5 Native addon handling

napi-rs produces a `.node` binary in `packages/data-engine/`. In development, workspace linking makes it accessible to the desktop package via `require('@blockwork/data-engine')`.

For now, running via `pnpm dev:desktop` is sufficient — packaging a distributable is out of scope. Production packaging would require electron-builder configuration for native addon bundling.

### 10.6 Demo workflow definition

`demo.blockwork` pre-built pipeline using startups.csv:

```json
{
  "version": "1.0",
  "workflow": {
    "id": "demo",
    "name": "Startup Analysis",
    "nodes": [
      { "instanceId": "n1", "blockId": "@blockwork/file-loader", "args": { "filePath": "./fixtures/startups.csv" }, "position": { "x": 100, "y": 200 } },
      { "instanceId": "n2", "blockId": "@blockwork/filter-transform", "args": { "column": "funding_m", "operator": "gt", "value": "10" }, "position": { "x": 400, "y": 200 } },
      { "instanceId": "n3", "blockId": "@blockwork/statistics", "args": { "groupBy": "sector", "column": "valuation_m", "function": "Mean" }, "position": { "x": 700, "y": 150 } },
      { "instanceId": "n4", "blockId": "@blockwork/sort", "args": { "column": "mean_valuation_m", "ascending": false }, "position": { "x": 1000, "y": 200 } }
    ],
    "connections": [
      { "id": "c1", "from": { "nodeId": "n1", "port": "data" }, "to": { "nodeId": "n2", "port": "data" } },
      { "id": "c2", "from": { "nodeId": "n2", "port": "filtered" }, "to": { "nodeId": "n3", "port": "data" } },
      { "id": "c3", "from": { "nodeId": "n3", "port": "stats" }, "to": { "nodeId": "n4", "port": "data" } }
    ]
  }
}
```

Pipeline: Load startups → Filter funding > $10M → Average valuation by sector → Sort by highest. Uses numeric filter to avoid string comparison issues with stage names.

Note: `filePath` uses a relative path. The main process resolves it relative to the app's resource directory. Needs a path resolution helper in the loadWorkflow handler.

### 10.7 Logger implementation

`Logger` interface: `{ info(msg: string): void, warn(msg: string): void, error(msg: string): void }`

Implementation: wraps `console.log/warn/error` in the main process, prefixed with `[blockId:nodeId]`. Logs appear in the terminal where Electron was launched. No UI log panel for v1.

### 10.8 Additional dependencies

Desktop `package.json` additions not mentioned elsewhere:
- `electron-store` — persists AI API key across sessions
- `nanoid` — generates node instance IDs
- `@vueuse/core` — utility composables (useDebounceFn, etc.)

### 10.9 startups.csv data shape

~200 rows. Columns:
- `company`: string (fictional startup names)
- `sector`: enum — "AI/ML", "Biotech", "Fintech", "SaaS", "Climate", "Cybersecurity"
- `stage`: enum — "Seed", "Series A", "Series B", "Series C", "Series D+"
- `funding_m`: float (funding in millions, 0.5–500)
- `valuation_m`: float (valuation in millions, 2–5000)
- `employees`: int (5–5000)
- `founded_year`: int (2015–2024)
- `hq_country`: string — "USA", "UK", "Germany", "Israel", "Spain", "Japan", "India", "Brazil"

Generated programmatically with realistic distributions (more Seed than Series D+, valuations correlated with stage, etc.).

### 10.10 electron-vite configuration

`electron-vite.config.ts` handles three build targets:
- **main**: Node.js target, can require native addons, entry: `electron/main.ts`
- **preload**: Node.js target with contextIsolation, entry: `electron/preload.ts`
- **renderer**: Browser target, Vue + Vite plugins, entry: `src/main.ts`

The main process build must mark `@blockwork/data-engine` as external (native addon, can't be bundled by Vite).

---

## 11. Verification Plan

1. `pnpm install` — clean install
2. `pnpm build` — all packages compile including Rust native addon
3. `pnpm test` — all test suites pass
4. `pnpm test:types` — SDK type-level checks pass
5. `pnpm dev:desktop` — Electron launches with dark UI
6. Manual: load demo.blockwork → verify startup data flows through pipeline
7. Manual: add blocks, connect, configure → verify output panel shows correct data
8. Manual: generate AI block (or load demo blocks) → use in pipeline → verify works
9. Manual: save workflow → close → reopen → load → verify restored
10. `pnpm gen:cells -- --rows 100000 --seed 42` produces the 100K Parquet fixture deterministically.
11. `fixtures/polars-demo.blockwork` loads in the desktop app and runs the four-node Polars pipeline.
12. `pnpm bench:polars -- --rows 50000000 --runs 5` reproduces the README benchmark numbers within tolerance.

---

*This document captures the pre-implementation design pass plus updates as the system evolved (Polars sidecar, IPC contract typing, the SDK builder migration from `arg.*` to `input.*`). It's deliberately preserved alongside the code so the design rationale survives the implementation — most architectural decisions show their reasoning here that the code can't.*
