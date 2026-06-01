# BlockWorks

[![CI](https://github.com/SanchayPahalwani/BlockWorks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SanchayPahalwani/BlockWorks/actions/workflows/ci.yml)

A reactive, visual builder for data pipelines: compose transformations on a node-based canvas, where each block is ~40 lines of typed TypeScript. The SDK types are clean enough to **anchor** the context an LLM needs to author a brand-new block — which is the whole point of the project.

> One probe of a single question: how clean can the block-authoring surface get when the type system carries the contract end-to-end? The substrate is bioinformatics-flavored (single-cell expression, sample metadata) because the design questions are sharpest where the data is rich and the users are domain experts, not programmers.

## Contents

[The SDK](#the-sdk) · [Architecture](#architecture) · [Design Decisions](#design-decisions-and-trade-offs) · [AI Block Generator](#ai-block-generator) · [Prior Art](#prior-art) · [Performance](#performance-100k-rows) · [Polars at 50M rows](#polars-at-50m-rows) · [What I'd Build Next](#what-id-build-next) · [Tech Stack](#tech-stack) · [Running Locally](#running-locally)

**Status** — *Shipped:* node-based canvas with reactive execution, 7 typed blocks, the AI Block Generator, the Rust columnar engine (to ~100K rows), three Polars-backed blocks (to 50M rows), 71 TypeScript + 33 Rust tests on CI (ubuntu + macOS). *Roadmap:* see [What I'd Build Next](#what-id-build-next).

---

## Demo

**Watch the 6-minute walkthrough:** https://www.youtube.com/watch?v=cso1mToSnng

It covers: live canvas execution on a sample-metadata pipeline, the Rust/TypeScript bridge, SDK authoring with `defineBlock()`, AI-generated blocks via Claude, 50M-row Polars analytics, and reproducible benchmarks.

![50M-row Polars pipeline running on the canvas with output table](docs/screens/01-canvas-50m.png)

*Polars Parquet Load → Filter → Aggregate → Sort, all running reactively on 50M rows of synthetic single-cell expression data.*

---

## The SDK

A new block is a single `defineBlock()` call. Here is the entire Filter block — 38 lines, verbatim from `blocks/filter-transform/index.ts`:

```typescript
import { defineBlock, input, port } from '@blockwork/sdk'
import type { ValidationError } from '@blockwork/sdk'

export default defineBlock({
  id: '@blockwork/filter-transform',
  version: '0.1.0',
  name: 'Filter',
  description: 'Filter rows based on a condition',
  inputs: { data: port.flexible('Input data') },
  outputs: { filtered: port.flexible('Filtered rows') },
  args: {
    column: input.columnSelect('data', { label: 'Column' }),
    operator: input.enum(
      ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'startsWith'] as const,
      { label: 'Operator', default: 'eq' },
    ),
    value: input.string({ label: 'Value' }),
  },
  outputSchema(inputs) {
    if (!inputs.data) return { filtered: null }
    return { filtered: { columns: inputs.data.columns, rowCount: 0 } }
  },
  validate(args, inputs) {
    const errors: ValidationError[] = []
    if (!inputs.data) errors.push({ message: 'Connect input data' })
    if (!args.column) errors.push({ arg: 'column', message: 'Select a column' })
    if (!args.value && args.value !== '') errors.push({ arg: 'value', message: 'Enter a value' })
    return errors
  },
  async run(ctx) {
    const input = ctx.getInput('data')
    if (!input) return
    const frameId = await ctx.engine.filter(input.frameId, ctx.args.column, ctx.args.operator, String(ctx.args.value))
    ctx.setOutput('filtered', frameId)
    const count = await ctx.engine.rowCount(frameId)
    ctx.log.info(`Filtered: ${input.rowCount} → ${count} rows`)
  },
})
```

Record-style args and ports. Type inference flows from `input.enum(['eq','gt'])` all the way to `ctx.args.operator: 'eq' | 'gt'`. Column-select dropdowns populate automatically from upstream schema — the block author never wires column names by hand. The `rowCount` + `ctx.log.info` calls in `run()` show the `ctx.engine` / `ctx.log` surface a block can reach.

![TypeScript inference flowing from input.enum to ctx.args.operator](docs/screens/02-sdk-types.png)

*Hover on `ctx.args.operator` inside `run()` — the literal-union type flows from the argument definition with no generics on the author's side.*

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

**Data flow is strictly unidirectional:** Pinia store → IPC sync → main process executes → IPC events (`nodeStatus`, `schemasUpdated`, `executionDone`) → store updates → Vue reactivity. The renderer never calls the engine directly; the main process never reads renderer state. Status flows as events, not request-response. Within an execution level, independent nodes are dispatched concurrently (`Promise.all`); because engine ops cross the IPC boundary into Rust, this is concurrency over IPC rather than multicore compute.

---

## Design Decisions and Trade-offs

| Decision | What we chose | What we gave up | Why it's worth it |
|---|---|---|---|
| `defineBlock()` — compile-time guarantees | One generic scope that flows arg types into `ctx.args`, port names into `ctx.getInput`/`setOutput` | Can't mutate manifests at runtime or share them across implementations | The type system enforces block correctness at authoring time, which is the point of an SDK |
| Schema propagation before execution | `outputSchema()` predicts output shape without touching data; feeds column-select dropdowns before the pipeline runs | Block authors must predict output schema (or return `null` if they can't) | Avoids a full execution round-trip per arg change |
| Single typed IPC interface | `BlockworkIPC` is one interface shared between preload and main | Can't add ad-hoc IPC calls without touching the SDK package | Adding a renderer→main call forces an SDK type change — caught at compile time, not at runtime |
| Rust holds data, TypeScript holds IDs | Every data access goes through IPC serialization | Overhead for small datasets (few-row tables) | Handles ~100K interactive rows; analytical scale is delegated to the Polars sidecar. The IPC boundary enforces separation, and frame lifecycle is deterministic (no GC-pause leaks) |
| Sampled CSV type inference | Column types inferred from the first 100 rows, then all rows parsed | A late type-shift (e.g. an int column that turns float at row 50K) is mis-typed and coerced to a default | Fast load on the interactive path; Polars does full-scan inference where correctness at scale matters |

---

## AI Block Generator

Click "Generate Block" → describe a transformation → Claude returns a working `defineBlock()` body → it's added to the canvas immediately. The SDK types **anchor** the LLM context: they're injected verbatim as the type spec, alongside the live workflow schema and a short set of authoring rules (async discipline, the Polars sidecar convention). The types carry type-correctness; the rules handle the rest. Generation works because the types are legible enough to read as a spec with minimal scaffolding around them.

Three pre-baked demo blocks ship with the app for API-key-less exploration:
- **High Value Filter** — column-select + numeric threshold
- **Region Summary** — group-by with Count + Sum + Mean
- **Multi-Column Statistics** — descriptive stats across a numeric column

![AI Block Generator producing a typed defineBlock body from a bio-flavored prompt](docs/screens/03-ai-generator.png)

### Security note (demo-only)

AI-generated block code is currently executed in the Electron main process via `new Function(defineBlock, arg, input, port, ...)(...)`. That is deliberate for demo legibility — the SDK surface is the entire trust boundary — and deliberately not production-safe. Anything Claude (or anyone editing the prompt) returns runs with main-process privileges.

**This is the one place the project would harden first.** The production path is a Node `vm` context or Web Worker with a capability allow-list (`ctx.engine`, `ctx.log`, no `fs` / `net` / `process`). Tengo — Platforma.bio's existing scripting DSL — solves exactly this problem on the workflow side: a sandbox with a capability surface for community-authored code. It is the natural graduation target for `new Function`-based AI-block execution, and the first integration point I'd push for. (This is the canonical description; [Prior Art](#prior-art) and [What I'd Build Next](#what-id-build-next) point back here.)

---

## Prior Art

The SDK design space for scientific workflows isn't empty. [Platforma.bio's `@platforma-sdk/model`](https://github.com/milaboratory/platforma) (and the surrounding `@platforma-sdk/*` packages) is the closest production-grade reference in this space — a chainable staged builder, separate model/UI/workflow packages, axis-aware `PFrame` data primitives with lineage, and Tengo as a sandboxable workflow DSL. Platforma is a shipping production platform; BlockWorks is a short probe of one question — how clean the authoring surface can get. The contrasts below are trade-offs at very different scales, not a scorecard.

| Platforma | BlockWorks | Why Platforma's choice is right at production scale |
|---|---|---|
| `BlockModelV3.create().args().output().sections().done()` chainable staged builder | Single-object `defineBlock({ … })` | Chainable form enables stepwise generic inference and richer per-stage type narrowing |
| Block packaged as Model / Workflow / UI / software / test sibling packages (see [`platforma-block-boilerplate`](https://github.com/milaboratory/platforma-block-boilerplate)) | Single-file blocks | The split gives better isolation, parallel ownership of model and UI, and a separate test scope |
| `PFrame` / `PColumn` / `PSpec` data primitives with axis-aware lineage tracking | Simplified `Frame` type | Axis-aware columns + lineage give reproducibility for free; my `Frame` is a stripped-down stand-in (a lazy columnar engine is on my roadmap — see below) |
| Tengo DSL for backend workflows | Pure TypeScript `run()` | A sandboxed, capability-limited DSL is the right call for community-authored workflows — exactly the graduation path for my `new Function` AI-block execution (see [Security note](#security-note-demo-only)) |
| S3-backed `block-tools` registry | In-process registry | A versioned, signed registry following the `block-tools` shape |
| `Pl*`-prefixed UI components (`PlBlockPage`, `PlDataTableV2`, …) | Raw Vue components | The prefixed component library gives visual consistency across the platform |

---

## Performance (100K rows)

Benchmark on a synthetic 100K-row sales schema (date, product, region, quantity, price — a neutral, well-typed dataset; the bioinformatics fixtures drive the Polars benchmark below), run via `pnpm -F @blockwork/data-engine bench`:

| Operation                                                          | Time   |
|--------------------------------------------------------------------|--------|
| `load_csv` (parse all rows; type inferred from a 100-row sample)   | ~44 ms |
| `filter` on numeric column                                         | ~32 ms |
| `aggregate` (Sum + Mean, 2 keys)                                   | ~23 ms |
| `sort` by float column                                             | ~43 ms |

_(Indicative — a single warm run per op on an in-memory frame, Apple M-series. Regenerate with `pnpm -F @blockwork/data-engine bench`. For multi-run methodology with median/p95, see the Polars benchmark below.)_

---

## Polars at 50M rows

The custom Rust engine handles the visual-pipeline use case to ~100K rows. For analytical queries at scale, BlockWorks ships three Polars-backed blocks (`polars-parquet-load`, `polars-filter`, `polars-aggregate`) and a standalone benchmark in [`packages/polars-benchmark`](packages/polars-benchmark) that runs three story-driven queries you'd see in single-cell analysis.

Dataset: 50M rows × 6 columns of synthetic single-cell long-format expression (`cell_id`, `gene`, `count`, `sample`, `tissue`, `condition`). ~50K cells × ~7.4K real HGNC gene symbols (Zipfian-sampled — housekeeping genes like GAPDH/ACTB/B2M dominate, rare genes appear sparsely) × 500 samples. Generate locally with `pnpm gen:cells -- --rows 50000000 --seed 42` (deterministic; the ~796 MB Parquet is gitignored).

| Query | min | median | p95 | peak RSS | result rows |
|---|---:|---:|---:|---:|---:|
| Q1: highly-variable genes (lung) | 82 ms | 94 ms | 218 ms | 1.2 GB | 100 |
| Q2: differential-expression-shaped query (group means, disease vs healthy) | 442 ms | 674 ms | 776 ms | 3.7 GB | 7,431 |
| Q3: top-5 genes per cell | 3298 ms | 3466 ms | 4856 ms | 3.4 GB | 250,000 |

_(Apple M-series, 16 GB RAM. 5 runs each, cold cache on run 1, warm on 2–5. Reproduce: `pnpm bench:polars -- --rows 50000000 --runs 5`.)_

Q2 is a differential-expression-*shaped* query — group means by condition. A real DE analysis would layer a statistical test on top (e.g. Wilcoxon or DESeq2 with multiple-testing correction); this benchmarks the grouping/aggregation such an analysis sits on. Q3 (top-N per cell) is the hardest — a window-style ordinal rank across ~50K cell partitions, not Polars's most-optimized path. The numbers reflect that honestly; in production this would be precomputed against a per-cell summary table rather than ranked on the fly.

![50M-row Polars benchmark terminal output, 5 runs each, on an Apple M-series machine](docs/screens/04-polars-bench.png)

### How the SDK absorbed Polars

Each Polars block imports `nodejs-polars` directly inside its `run()`. A sidecar `PolarsStore` in the runtime holds Polars LazyFrames keyed by `polars:<uuid>` IDs. The existing `EngineAdapter` is wrapped to dispatch `polars:*` IDs to the sidecar for `schema()` and `dropFrame()`; everything else routes to the Rust engine unchanged. The terminal block (`polars-aggregate`) calls `lf.collect()`, writes a temp CSV, and hands off to `engine.loadCsv()` — so the existing sort and output-table blocks consume Polars output without modification.

The SDK contract didn't change. The runtime gained ~120 lines across two files — an 86-line sidecar store (`polars-store.ts`) and a 38-line dispatch wrapper (`engine-polars-dispatch.ts`). A second engine slotted in via a prefix convention, not a port-type explosion — exactly the kind of extensibility the SDK was built for.

The canvas demo: open [`fixtures/polars-demo.blockwork`](fixtures/polars-demo.blockwork) in `pnpm dev:desktop` — a four-node pipeline (Polars Parquet Load → Polars Filter → Polars Aggregate → Sort) running on the committed 100K cell-expression fixture by default; point the loader at `cell-expression-50m.parquet` (after generating it) to see it on the full dataset.

---

## What I'd Build Next

- **Lazy columnar engine via Polars (shipped) and DataFusion (next)** — three Polars-backed blocks ship alongside the custom Rust engine; numbers and methodology in [Polars at 50M rows](#polars-at-50m-rows). DataFusion is the next engine to slot in via the same sidecar-store + prefix-dispatch pattern, with Parquet as the on-disk frame format.
- **Block marketplace** — versioned manifests, dependency resolution between blocks whose output schemas feed each other. Extends the manifest format, adds a registry server, keeps the runtime unchanged.
- **Schema evolution** — when upstream output changes, downstream blocks need migration paths. Automatic compatibility checks with clear error messages rather than silent breakage.
- **Capability system** — `ctx.http`, `ctx.fs`, `ctx.llm` as registered capabilities rather than methods on `EngineAPI`. The `BlockContext` already reads this way; the change is moving from a fixed `engine` field to a `capabilities` map.
- **Execution sandboxing** — graduate AI-generated blocks off `new Function` in the main process onto a `vm` context / Web Worker (or Tengo) with a capability allow-list, so community blocks run without trusting their code. Rationale and the Tengo path are in the [Security note](#security-note-demo-only).
- **Column arithmetic** — `engine.addComputedColumn(frameId, expression)` lets blocks derive new columns (e.g. `revenue = quantity * price`) without pushing a full pipeline of custom transforms.
- **Streaming execution** — row-batch streaming through the pipeline for files larger than memory. Requires changing `FrameStore` from full-frame IDs to batched iterators; the block author's API stays the same.
- **Telemetry overlay** — per-node timing and row counts rendered on the canvas, plus a "slow node" hint system.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Data engine | Rust + napi-rs | Typed columnar storage, single-pass CSV load with sampled type inference, in-memory filter / sort / group-by — a deliberately small hand-rolled engine to ~100K rows; Polars handles scale |
| Analytical engine | Polars (via `nodejs-polars`) | 50M-row lazy plans, predicate pushdown, projection pruning — slotted in alongside the Rust engine (see [Polars at 50M rows](#polars-at-50m-rows)) |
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
git clone https://github.com/SanchayPahalwani/BlockWorks.git
cd BlockWorks
pnpm install
pnpm build              # Rust engine + all TypeScript packages
pnpm dev:desktop        # Electron in dev mode
pnpm test               # all test suites (rust + ts)
pnpm test:types         # SDK type-level checks
pnpm -F @blockwork/data-engine bench           # 100K-row Rust-engine benchmark
pnpm gen:cells -- --rows 50000000 --seed 42     # generate the 50M Polars fixture (one-time, ~40 s, ~796 MB; script bumps Node heap to 8 GB)
pnpm bench:polars -- --rows 50000000 --runs 5   # 50M-row Polars benchmark (Q1/Q2/Q3, ~25 s total)
```

First time running? Open one of the included workflows from the top bar (Cmd+O / Ctrl+O):
- `fixtures/demo.blockwork` — 200-row startup-funding dataset (4-node pipeline)
- `fixtures/bio-demo.blockwork` — 10K-row sample-metadata dataset (4-node pipeline)
- `fixtures/generated-block-demo.blockwork` — bio pipeline + two AI-generated blocks (`qc-pass-rate-by-tissue`, `failing-qc-count`) running alongside hand-authored ones
- `fixtures/polars-demo.blockwork` — Polars-backed pipeline (Parquet Load → Filter → Aggregate → Sort) on the committed 100K cell-expression fixture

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

**71 TypeScript test cases + 33 Rust unit tests; both run on every push (ubuntu + macOS) via CI.** All TS suites run via `pnpm -w test` (Turbo-cached).

---

## License

MIT.
