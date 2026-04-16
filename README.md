# BlockWorks

A reactive visual data pipeline builder. Compose CSV transformations through a node-based canvas. Data lives in a Rust columnar engine; blocks are authored as 25 lines of typed TypeScript; the AI Block Generator produces new blocks from natural-language descriptions — with the SDK types serving as the entire LLM context.

> BlockWorks explores how clean the surface for authoring data-pipeline blocks can be when the type system carries the contract end-to-end — and what happens when you let an LLM author against that same surface. The substrate is bioinformatics-flavored (single-cell expression, sample metadata) because the design questions are sharpest where the data is rich and the users are domain experts, not programmers.

## Screens

> _(screenshot / GIF placeholder — add after demo recording)_

---

## The SDK

A new block is ~35 lines of typed TypeScript. Here is the entire Filter block:

```typescript
import { defineBlock, arg, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/filter-transform',
  version: '0.1.0',
  name: 'Filter',
  description: 'Filter rows based on a condition',

  inputs:  { data: port.flexible('Input data') },
  outputs: { filtered: port.flexible('Filtered rows') },

  args: {
    column:   arg.columnSelect('data', { label: 'Column' }),
    operator: arg.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'] as const, { label: 'Operator', default: 'eq' }),
    value:    arg.string({ label: 'Value' }),
  },

  outputSchema(inputs) {
    return inputs.data
      ? { filtered: { columns: inputs.data.columns, rowCount: 0 } }
      : { filtered: null }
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
      input.frameId, ctx.args.column, ctx.args.operator, ctx.args.value,
    )
    ctx.setOutput('filtered', frameId)
  },
})
```

A single `defineBlock()` call. Record-style args and ports. Type inference flows from `arg.enum(['eq','gt'])` all the way to `ctx.args.operator: 'eq' | 'gt'`. Column-select dropdowns populate automatically from upstream schema — the block author never wires column names by hand.

---

## AI Block Generator

Click "Generate Block" → describe a transformation → Claude returns a working `defineBlock()` body → it's added to the canvas immediately. The SDK types are the _entire_ LLM context; generation works because the types are clean enough that a model can read them as a spec.

Three pre-baked demo blocks ship with the app for API-key-less exploration:
- **High Value Filter** — column-select + numeric threshold
- **Region Summary** — group-by with Count + Sum + Mean
- **Multi-Column Statistics** — descriptive stats across a numeric column

---

## Design Decisions and Trade-offs

| Decision | What we chose | What we gave up | Why it's worth it |
|---|---|---|---|
| `defineBlock()` — compile-time guarantees | One generic scope that flows arg types into `ctx.args`, port names into `ctx.getInput`/`setOutput` | Can't mutate manifests at runtime or share them across implementations | The type system enforces block correctness at authoring time, which is the point of an SDK |
| Schema propagation before execution | `outputSchema()` predicts output shape without touching data; feeds column-select dropdowns before the pipeline runs | Block authors must predict output schema (or return `null` if they can't) | UX that would otherwise require a full execution round-trip per arg change |
| Single typed IPC interface | `BlockworkIPC` is one interface shared between preload and main | Can't add ad-hoc IPC calls without touching the SDK package | The boundary between renderer and main is the API boundary — rigidity there is a feature |
| Rust holds data, TypeScript holds IDs | Every data access goes through IPC serialization | Overhead for small datasets (few-row tables) | Architecture scales to 100K+ rows, IPC boundary enforces separation, frame lifecycle is deterministic (no GC-pause leaks) |

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Vue 3 Renderer                                         │
│  ┌──────────┐ ┌───────────┐ ┌──────────────────────┐    │
│  │ Palette  │ │  Canvas   │ │  Output Panel        │    │
│  │ (blocks) │ │ (Vue Flow)│ │  (paged data table)  │    │
│  └──────────┘ └───────────┘ └──────────────────────┘    │
│  ┌───────────────────────────────────────────────────┐  │
│  │  Pinia stores — workflow, schemas, statuses       │  │
│  └───────────────────────────────────────────────────┘  │
└───────────────────────┬─────────────────────────────────┘
                        │ typed IPC (BlockworkIPC)
┌───────────────────────┴─────────────────────────────────┐
│  Electron Main Process                                  │
│  ┌──────────┐ ┌──────────┐ ┌──────────────────────┐     │
│  │Scheduler │ │ Executor │ │ Block Registry       │     │
│  │(Kahn +   │ │(per-level│ │ (manifest + factory  │     │
│  │ dirty set│ │ parallel)│ │  + dynamic register) │     │
│  └──────────┘ └──────────┘ └──────────────────────┘     │
│  ┌──────────┐ ┌──────────────────────────────────────┐  │
│  │FrameStore│ │ SchemaGraph                          │  │
│  │(drops    │ │ (pre-execution schema propagation)   │  │
│  │stale IDs)│ │                                      │  │
│  └──────────┘ └──────────────────────────────────────┘  │
└───────────────────────┬─────────────────────────────────┘
                        │ napi-rs
┌───────────────────────┴─────────────────────────────────┐
│  Rust Data Engine                                       │
│  Columnar storage · CSV type inference                  │
│  Filter · Aggregate · Sort · Paged JSON export          │
└─────────────────────────────────────────────────────────┘
```

**Data flow is strictly unidirectional:** Pinia store → IPC sync → main process executes → IPC events (`nodeStatus`, `schemasUpdated`, `executionDone`) → store updates → Vue reactivity. The renderer never calls the engine directly; the main process never reads renderer state. Status flows as events, not request-response.

---

## Performance (100K rows)

Benchmark on the sales schema (date, product, region, quantity, price), run via `pnpm -F @blockwork/data-engine bench`:

| Operation                         | Time       |
|-----------------------------------|------------|
| `load_csv` (full parse + infer)   | `43.8 ms`    |
| `filter` on numeric column        | `32.4 ms`  |
| `aggregate` (Sum + Mean, 2 keys)  | `23.2 ms`     |
| `sort` by float column            | `42.6 ms`    |

_(Numbers from an Apple M-series machine — regenerate with `pnpm -F @blockwork/data-engine bench`.)_

---

## What I'd Build Next

- **Block marketplace** — versioned manifests, dependency resolution between blocks whose output schemas feed each other. Extends the manifest format, adds a registry server, keeps the runtime unchanged.
- **Schema evolution** — when upstream output changes, downstream blocks need migration paths. Automatic compatibility checks with clear error messages rather than silent breakage.
- **Capability system** — `ctx.http`, `ctx.fs`, `ctx.llm` as registered capabilities rather than methods on `EngineAPI`. The `BlockContext` already reads this way; the change is moving from a fixed `engine` field to a `capabilities` map.
- **Execution sandboxing** — AI-generated blocks currently run in the main process via `new Function`. A Node `vm` context or Web Worker with a capability allow-list would let community blocks run without trusting their code.
- **Column arithmetic** — `engine.addComputedColumn(frameId, expression)` lets blocks derive new columns (e.g. `revenue = quantity * price`) without pushing a full pipeline of custom transforms.
- **Streaming execution** — row-batch streaming through the pipeline for files larger than memory. Requires changing `FrameStore` from full-frame IDs to batched iterators; the block author's API stays the same.
- **Telemetry overlay** — per-node timing and row counts rendered on the canvas, plus a "slow node" hint system.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Data engine | Rust + napi-rs | Cache-friendly columnar ops, zero-copy frame selection, foundation for parallel joins |
| SDK | TypeScript | LLM-friendly types, compile-time correctness, builder-function API |
| Runtime | TypeScript | DAG scheduling, decoupled from rendering, testable via MockEngine |
| Desktop | Electron + Vue 3 | Native file access, typed IPC bridge, Composition API + Pinia composition stores |
| Canvas | Vue Flow | Production node graph with handles, custom nodes, connection management |
| Build | pnpm + Turborepo + electron-vite | Workspace dependency graph, parallel builds, Electron-specific bundling |

---

## Running Locally

```bash
git clone <repo>
cd BlockWorks
pnpm install
pnpm build              # Rust engine + all TypeScript packages
pnpm dev:desktop        # Electron in dev mode
pnpm test               # all test suites (rust + ts)
pnpm test:types         # SDK type-level checks
pnpm -F @blockwork/data-engine bench   # 100K-row performance benchmark
```

First time running? Open `fixtures/demo.blockwork` from the top bar (Cmd+O / Ctrl+O) — it loads the 200-row startup dataset and runs the full pipeline.

---

## Project Structure

```
BlockWorks/
├── packages/
│   ├── data-engine/    # Rust columnar engine (napi-rs)
│   ├── sdk/            # defineBlock + types + BlockworkIPC contract
│   ├── runtime/        # Registry, Scheduler, Executor, FrameStore, SchemaGraph
│   ├── cli/            # `blockwork create <name>` scaffolder
│   └── desktop/        # Electron main + preload + Vue 3 renderer
├── blocks/
│   ├── file-loader/
│   ├── filter-transform/
│   ├── sort/
│   └── statistics/
├── fixtures/
│   ├── startups.csv    # 200-row demo dataset
│   └── demo.blockwork  # pre-built workflow
├── scripts/
│   └── generate-startups.ts   # regenerate the demo dataset
├── docs/
│   └── design.md         # design spec — SDK, runtime, Polars, AI generator
└── README.md
```

---

## Testing

- **Rust unit tests** — `cargo test` in `packages/data-engine` (column / frame / ops)
- **Engine integration** — vitest in `packages/data-engine/__test__` against `sales.csv`
- **SDK contract tests** — vitest in `packages/sdk/__test__` + `tsc --noEmit` type-level tests
- **Runtime unit tests** — MockEngine-based in `packages/runtime/__test__/runtime.spec.ts`
- **Full-stack integration** — real Engine + real blocks in `packages/runtime/__test__/integration.spec.ts`
- **Performance benchmark** — 100K-row `packages/data-engine/__test__/benchmark.spec.ts`

All TS suites run via `pnpm -w test` (Turbo-cached).

---

## License

MIT.
