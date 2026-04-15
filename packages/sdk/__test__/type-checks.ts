// Type-level tests — checked by `tsc --noEmit`, never executed at runtime.

import type {
  BlockModel,
  BlockworkIPC,
  ColumnSchema,
  EngineAPI,
  FrameSchema,
  NodeStatus,
} from '../src/index.js'

// ---------------------------------------------------------------------------
// Type-level assertion helpers
// ---------------------------------------------------------------------------

type Expect<T extends true> = T
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
  ? true
  : false

// ---------------------------------------------------------------------------
// Verify FrameSchema shape
// ---------------------------------------------------------------------------

type _1 = Expect<Equal<FrameSchema['columns'], ColumnSchema[]>>
type _2 = Expect<Equal<FrameSchema['rowCount'], number>>

// ---------------------------------------------------------------------------
// Verify NodeStatus union is complete (6 states)
// ---------------------------------------------------------------------------

type _3 = Expect<
  Equal<
    NodeStatus['state'],
    'idle' | 'running' | 'completed' | 'error' | 'blocked' | 'validationError'
  >
>

// ---------------------------------------------------------------------------
// Verify BlockModel.run returns Promise<void>
// ---------------------------------------------------------------------------

type _4 = Expect<Equal<ReturnType<BlockModel['run']>, Promise<void>>>

// ---------------------------------------------------------------------------
// Verify BlockworkIPC.engine has all required methods
// ---------------------------------------------------------------------------

type _5 = Expect<
  Equal<
    keyof BlockworkIPC['engine'],
    | 'loadCsv'
    | 'schema'
    | 'filter'
    | 'aggregate'
    | 'sort'
    | 'toJsonPage'
    | 'getColumnData'
    | 'columnNames'
    | 'rowCount'
    | 'dropFrame'
  >
>

// ---------------------------------------------------------------------------
// Verify EngineAPI matches BlockworkIPC.engine keys
// ---------------------------------------------------------------------------

type _6 = Expect<Equal<keyof EngineAPI, keyof BlockworkIPC['engine']>>
