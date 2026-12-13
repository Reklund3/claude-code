// Input-space tests for two pure functions of the flow-viewer advisor: B-119 (only
// a bound session.load result counts as a swap) and B-144 (ensureAdvisor keeps a
// valid state and repairs a broken one). hooks/advisor.ts exports
// `swapBound(result: unknown): boolean`, true only for an object whose `id` is a
// non-empty string and whose `skip` is `undefined`, and
// `ensureAdvisor(raw: unknown): AdvisorState`. Both are pure, so this file needs no
// harness. Rows for the contract's revision 5 additions are written ahead of the
// implementation, so they may fail until it lands.
//
// Every Examples row is its own test, named `B-119 row <n>: <result> -> swapBound
// answers <bound>` or `B-144 row <n>: <input> -> <output>`, so a failing row names
// itself in the runner's output.
//
// hooks/advisor.ts exists and exports swapBound and ensureAdvisor, and each row
// prints its own name. A dynamic import() is not an alternative to the static
// import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { ensureAdvisor, swapBound } from './advisor'

// Scenario Outline: B-119 Only a bound session.load result counts as a swap
const ROWS: { result: any; shown: string; bound: boolean }[] = [
  { result: { id: 's2' }, shown: '{ id: "s2" }', bound: true },
  { result: { id: 's2', skip: undefined }, shown: '{ id: "s2", skip: undefined }', bound: true },
  { result: { skip: 'on hold' }, shown: '{ skip: "on hold" }', bound: false },
  { result: { id: '' }, shown: '{ id: "" }', bound: false },
  { result: { id: 7 }, shown: '{ id: 7 }', bound: false },
  { result: {}, shown: '{}', bound: false },
  { result: null, shown: 'null', bound: false },
]

ROWS.forEach((row, i) => {
  test(`B-119 row ${i + 1}: ${row.shown} -> swapBound answers ${row.bound}`, () => {
    expect(swapBound(row.result)).toBe(row.bound)
  })
})

// Scenario Outline: B-144 ensureAdvisor keeps a valid state and repairs a broken one
// The empty state is { markers: [], requestSeq: 0, mainSpawnSeq: 0, mainDispatched: [] }.
const EMPTY = { markers: [], requestSeq: 0, mainSpawnSeq: 0, mainDispatched: [] }

const marker = (i: number): any => ({
  id: `m${i}`,
  loop: 'loop-1',
  turnId: `t${i}`,
  stepIndex: i,
  requestSeq: i,
  reason: 'unclassified',
})

// A valid state with `markers`, requestSeq 3, mainSpawnSeq 4, mainDispatched ["architect"].
const validState = (markers: any[], extra: any = {}): any => ({
  markers,
  requestSeq: 3,
  mainSpawnSeq: 4,
  mainDispatched: ['architect'],
  ...extra,
})

const REPORT = { agentId: 'a1', subagentType: 'coding-lead', blocked: true, mainSpawnSeq: 4 }

const fullState = validState(
  [marker(1), { ...marker(2), reason: 'blocked-slice checkpoint (inferred)', startedAt: 10, endedAt: 20 }],
  { lastLeadReport: REPORT },
)
const { id: _noId, ...markerWithoutId } = marker(2)
const markers250 = Array.from({ length: 250 }, (_, i) => marker(i + 1))

const ENSURE_ROWS: { input: any; shown: string; output: any; result: string }[] = [
  {
    input: fullState,
    shown: 'a valid state with 2 markers, requestSeq 3, mainSpawnSeq 4, mainDispatched ["architect"], a lastLeadReport',
    output: fullState,
    result: 'a value deep-equal to the input',
  },
  { input: undefined, shown: 'undefined', output: EMPTY, result: 'the empty state' },
  { input: 42, shown: '42', output: EMPTY, result: 'the empty state' },
  {
    input: { markers: 'x', mainSpawnSeq: 'y' },
    shown: '{ markers: "x", mainSpawnSeq: "y" }',
    output: EMPTY,
    result: 'the empty state',
  },
  {
    input: validState([marker(1), markerWithoutId]),
    shown: 'a valid state whose markers hold one valid record and one with no id',
    output: validState([marker(1)]),
    result: 'the state with only the valid marker',
  },
  {
    input: validState([{ ...marker(1), reason: 'maybe' }]),
    shown: 'a valid state whose marker has reason "maybe"',
    output: validState([]),
    result: 'the state with that marker removed',
  },
  {
    input: validState([marker(1)], { lastLeadReport: { ...REPORT, subagentType: 'architect' } }),
    shown: 'a valid state whose lastLeadReport has subagentType "architect"',
    output: validState([marker(1)]),
    result: 'the state with no lastLeadReport',
  },
  {
    input: validState([marker(1)], { mainDispatched: ['coder', 5, null] }),
    shown: 'a valid state whose mainDispatched is ["coder", 5, null]',
    output: validState([marker(1)], { mainDispatched: ['coder'] }),
    result: 'the state with mainDispatched ["coder"]',
  },
  {
    input: validState(markers250),
    shown: 'a valid state with 250 valid markers',
    output: validState(markers250.slice(50)),
    result: 'the state with the newest 200 markers',
  },
]

ENSURE_ROWS.forEach((row, i) => {
  test(`B-144 row ${i + 1}: ${row.shown} -> ${row.result}`, () => {
    expect(ensureAdvisor(row.input)).toEqual(row.output)
  })
})
