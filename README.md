# BlockWorks

[![CI](https://github.com/SanchayPahalwani/BlockWorks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SanchayPahalwani/BlockWorks/actions/workflows/ci.yml)

A reactive visual data pipeline builder. Compose CSV transformations through a node-based canvas. Data lives in a Rust columnar engine; blocks are authored as 25 lines of typed TypeScript; the AI Block Generator produces new blocks from natural-language descriptions — with the SDK types serving as the entire LLM context.

> BlockWorks explores how clean the surface for authoring data-pipeline blocks can be when the type system carries the contract end-to-end — and what happens when you let an LLM author against that same surface. The substrate is bioinformatics-flavored (single-cell expression, sample metadata) because the design questions are sharpest where the data is rich and the users are domain experts, not programmers.

## Demo

> **🎥 Watch the 6-minute walkthrough:** _(link added after recording)_

The demo covers: live canvas execution on a sample-metadata pipeline, the Rust/TypeScript bridge, SDK authoring with `defineBlock()`, AI-generated blocks via Claude, 50M-row Polars analytics, and reproducible benchmarks.

## Screens

![50M-row Polars pipeline running on the canvas with output table](docs/screens/01-canvas-50m.png)

*Polars Parquet Load → Filter → Aggregate → Sort, all running reactively on 50M rows of synthetic single-cell expression data.*

---

## The SDK

A new block is ~35 lines of typed TypeScript. Here is the entire Filter block:

```typescript
import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/filter-transform',
  version: '0.1.0',
  name: 'Filter',
  description: 'Filter rows based on a condition',

  inputs:  { data: port.flexible('Input data') },
  outputs: { filtered: port.flexible('Filtered rows') },

  args: {
    column:   input.columnSelect('data', { label: 'Column' }),
    operator: input.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'] as const, { label: 'Operator', default: 'eq' }),
    value:    input.string({ label: 'Value' }),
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

A single `defineBlock()` call. Record-style args and ports. Type inference flows from `input.enum(['eq','gt'])` all the way to `ctx.args.operator: 'eq' | 'gt'`. Column-select dropdowns populate automatically from upstream schema — the block author never wires column names by hand.

![TypeScript inference flowing from input.enum to ctx.args.operator](docs/screens/02-sdk-types.png)

*Hover on `ctx.args.operator` inside `run()` — the literal-union type flows from the argument definition with no generics on the author's side.*

---

## AI Block Generator

Click "Generate Block" → describe a transformation → Claude returns a working `defineBlock()` body → it's added to the canvas immediately. The SDK types are the _entire_ LLM context; generation works because the types are clean enough that a model can read them as a spec.

Three pre-baked demo blocks ship with the app for API-key-less exploration:
- **High Value Filter** — column-select + numeric threshold
- **Region Summary** — group-by with Count + Sum + Mean
- **Multi-Column Statistics** — descriptive stats across a numeric column

![AI Block Generator producing a typed defineBlock body from a bio-flavored prompt](docs/screens/03-ai-generator.png)

### Security note (demo-only)

AI-generated block code is currently executed in the Electron main process via `new Function(defineBlock, arg, input, port, ...)(...)`. That is deliberate for demo legibility — the SDK surface is the entire trust boundary — and deliberately not production-safe. Anything Claude (or anyone editing the prompt) returns runs with main-process privileges.

The production migration path is named in [What I'd Build Next](#what-id-build-next) under **Execution sandboxing**: a Node `vm` context or Web Worker with a capability allow-list (`ctx.engine`, `ctx.log`, no `fs` / `net` / `process`). Tengo — Platforma.bio's existing scripting DSL — solves exactly the same problem on the workflow side, and would be the first integration point for community-authored blocks.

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

## Polars at 50M rows

The custom Rust engine handles the visual-pipeline use case to ~100K rows. For analytical queries at scale, BlockWorks ships three Polars-backed blocks (`polars-parquet-load`, `polars-filter`, `polars-aggregate`) and a standalone benchmark in [`packages/polars-benchmark`](packages/polars-benchmark) that runs three story-driven queries you'd see in single-cell analysis.

Dataset: 50M rows × 6 columns of synthetic single-cell long-format expression (`cell_id`, `gene`, `count`, `sample`, `tissue`, `condition`). ~50K cells × ~7.4K real HGNC gene symbols (Zipfian-sampled — housekeeping genes like GAPDH/ACTB/B2M dominate, rare genes appear sparsely) × 500 samples. Generate locally with `pnpm gen:cells -- --rows 50000000 --seed 42` (deterministic; the 732 MB Parquet is gitignored).

| Query | min | median | p95 | peak RSS | result rows |
|---|---:|---:|---:|---:|---:|
| Q1: highly-variable genes (lung) | 82 ms | 94 ms | 218 ms | 1.2 GB | 100 |
| Q2: differential expression (disease vs healthy) | 442 ms | 674 ms | 776 ms | 3.7 GB | 7,431 |
| Q3: top-5 genes per cell | 3298 ms | 3466 ms | 4856 ms | 3.4 GB | 250,000 |

_(Apple M-series, 16 GB RAM. 5 runs each, cold cache on run 1, warm on 2–5. Reproduce: `pnpm bench:polars -- --rows 50000000 --runs 5`.)_

Q3 (top-N per cell) is the hardest — a window-style ordinal rank across ~50K cell partitions, not Polars's most-optimized path. The numbers reflect that honestly; in production this would be precomputed against a per-cell summary table rather than ranked on the fly.

![50M-row Polars benchmark terminal output, 5 runs each, on an Apple M-series machine](docs/screens/04-polars-bench.png)

### How the SDK absorbed Polars

Each Polars block imports `nodejs-polars` directly inside its `run()`. A sidecar `PolarsStore` in the runtime holds Polars LazyFrames keyed by `polars:<uuid>` IDs. The existing `EngineAdapter` is wrapped to dispatch `polars:*` IDs to the sidecar for `schema()` and `dropFrame()`; everything else routes to the Rust engine unchanged. The terminal block (`polars-aggregate`) calls `lf.collect()`, writes a temp CSV, and hands off to `engine.loadCsv()` — so the existing sort and output-table blocks consume Polars output without modification.

The SDK contract didn't change. The runtime gained ~80 lines (the sidecar + the dispatch wrapper). That's the SDK signal: a new engine slotted in via a prefix convention, not a port-type explosion.

The canvas demo: open [`fixtures/polars-demo.blockwork`](fixtures/polars-demo.blockwork) in `pnpm dev:desktop` — a four-node pipeline (Polars Parquet Load → Polars Filter → Polars Aggregate → Sort) running on the 100K fixture by default; swap to `cell-expression-50m.parquet` to see it on the full dataset.

---

## Prior Art

The SDK design space for scientific workflows isn't empty. [Platforma.bio's `@platforma-sdk/model`](https://github.com/milaboratory/blockworks-sdk) (and the surrounding `@platforma-sdk/*` packages) is the closest production-grade reference in this space — a chainable staged builder, separate model/UI/workflow packages, axis-aware `PFrame` data primitives with lineage, and Tengo as a sandboxable workflow DSL. BlockWorks makes different trade-offs, deliberately:

| Platforma | BlockWorks | Where the @platforma-sdk choice is stronger |
|---|---|---|
| `BlockModelV3.create().args().output().sections().done()` chainable staged builder | Single-object `defineBlock({ … })` | Chainable form for stepwise generic inference and richer per-stage type narrowing |
| Block packaged as Model / Workflow / UI / software / test sibling packages | Single-file blocks | The triad — better isolation, parallel ownership of model and UI, separate test scope |
| `PFrame` / `PColumn` / `PSpec` data primitives with lineage tracking | Simplified `Frame` type | `PFrame` for axis-aware tabular results; lineage gives reproducibility for free. Underneath, lean on **DataFusion** for lazy columnar plans and **Parquet** as the on-disk frame format — the hand-rolled Rust ops here are placeholders for that |
| Tengo DSL for backend workflows | Pure TypeScript `run()` | Either, depending on sandboxing requirements; Tengo is the right call for community-authored workflows. Its sandbox + capability surface is exactly what `new Function`-based AI-block execution would graduate to — first integration point I'd push for |
| S3-backed `block-tools` registry | In-process registry | A versioned, signed registry following the `block-tools` shape |
| `Pl*`-prefixed UI components (`PlBlockPage`, `PlDataTableV2`, …) | Raw Vue components | Adopt the prefixed component library for visual consistency with the rest of the platform |

---

## What I'd Build Next

- **Lazy columnar engine via Polars (shipped) and DataFusion (next)** — three Polars-backed blocks ship alongside the custom Rust engine; numbers and methodology in [Polars at 50M rows](#polars-at-50m-rows). DataFusion is the next engine to slot in via the same sidecar-store + prefix-dispatch pattern. Parquet is the on-disk frame format.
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
| Analytical engine | Polars (via `nodejs-polars`) | 50M-row lazy plans, predicate pushdown, projection pruning — slotted in next to the Rust engine via a sidecar store + `polars:*` prefix dispatch |
| SDK | TypeScript | LLM-friendly types, compile-time correctness, builder-function API |
| Runtime | TypeScript | DAG scheduling, decoupled from rendering, testable via MockEngine |
| Desktop | Electron + Vue 3 | Native file access, typed IPC bridge, Composition API + Pinia composition stores |
| Canvas | Vue Flow | Production node graph with handles, custom nodes, connection management |
| Build | pnpm + Turborepo + electron-vite | Workspace dependency graph, parallel builds, Electron-specific bundling |

---

## Design

The pre-implementation design pass is preserved in [docs/design.md](docs/design.md) — type-system mechanics, the IPC contract, the Polars sidecar pattern, and the AI-generator prompt design, with annotations on how each held up against the actual build.

---

## Running Locally

Requires **Node ≥22** and **pnpm 10**. Rust toolchain is needed for the data engine (`rustup` default toolchain is fine).

```bash
git clone <repo>
cd BlockWorks
pnpm install
pnpm build              # Rust engine + all TypeScript packages
pnpm dev:desktop        # Electron in dev mode
pnpm test               # all test suites (rust + ts)
pnpm test:types         # SDK type-level checks
pnpm -F @blockwork/data-engine bench           # 100K-row Rust-engine benchmark
pnpm gen:cells -- --rows 50000000 --seed 42     # generate the 50M Polars fixture (one-time, ~40 s, 732 MB; script bumps Node heap to 8 GB)
pnpm bench:polars -- --rows 50000000 --runs 5   # 50M-row Polars benchmark (Q1/Q2/Q3, ~25 s total)
```

First time running? Open one of the included workflows from the top bar (Cmd+O / Ctrl+O):
- `fixtures/demo.blockwork` — 200-row startup-funding dataset (4-node pipeline)
- `fixtures/bio-demo.blockwork` — 10K-row sample-metadata dataset (4-node pipeline)
- `fixtures/generated-block-demo.blockwork` — bio pipeline + two AI-generated blocks (`qc-pass-rate-by-tissue`, `failing-qc-count`) running alongside hand-authored ones
- `fixtures/polars-demo.blockwork` — Polars-backed pipeline (Parquet Load → Filter → Aggregate → Sort) on 100K cell-expression rows
- Swap the file-loader path to `./rnaseq-100k.csv` to see the same pipeline run on 100K rows.

---

## Project Structure

```
BlockWorks/
├── packages/
│   ├── data-engine/        # Rust columnar engine (napi-rs)
│   ├── sdk/                # defineBlock + types + BlockworkIPC contract
│   ├── runtime/            # Registry, Scheduler, Executor, FrameStore, SchemaGraph, PolarsStore + dispatch
│   ├── cli/                # `blockwork create <name>` scaffolder
│   ├── polars-benchmark/   # standalone Polars CLI bench (3 queries × 50M rows)
│   └── desktop/            # Electron main + preload + Vue 3 renderer
├── blocks/
│   ├── file-loader/
│   ├── filter-transform/
│   ├── sort/
│   ├── statistics/
│   ├── polars-parquet-load/
│   ├── polars-filter/
│   └── polars-aggregate/
├── fixtures/
│   ├── startups.csv                    # 200-row startup-funding dataset
│   ├── demo.blockwork                  # startup-analysis pipeline
│   ├── rnaseq-10k.csv                  # 10K-row sample-metadata dataset
│   ├── rnaseq-100k.csv                 # 100K-row sample-metadata dataset
│   ├── bio-demo.blockwork              # sample-metadata pipeline
│   ├── cell-expression-100k.parquet    # 100K-row single-cell long-format (committed)
│   └── polars-demo.blockwork           # Polars pipeline (load → filter → aggregate → sort)
├── scripts/
│   ├── generate-startups.ts           # regenerate the startup dataset
│   ├── generate-rnaseq.ts             # regenerate the bio dataset
│   ├── generate-cell-expression.ts    # regenerate the single-cell Parquet (any size)
│   └── polars-smoketest.ts            # nodejs-polars binary smoke check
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
