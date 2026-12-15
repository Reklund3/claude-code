// Input-space tests for two pure functions of the flow-viewer advisor: B-119 (only
// a bound session.load result counts as a swap) and B-144 (ensureAdvisor keeps a
// valid state and repairs a broken one). hooks/advisor.ts exports
// `swapBound(result: unknown): boolean`, true only for an object whose `id` is a
// non-empty string and whose `skip` is `undefined`, and
// `ensureAdvisor(raw: unknown): AdvisorState`. Both are pure, so this file needs no
// harness. The tests run against hooks/advisor.ts, which implements them.
//
// Every Examples row is its own test, named `B-119 row <n>: <result> -> swapBound
// answers <bound>` or `B-144 row <n>: <input> -> <output>`, so a failing row names
// itself in the runner's output.
//
// hooks/advisor.ts exports swapBound and ensureAdvisor (and the other pure helpers
// the rows below import), and each row prints its own name. A dynamic import() is not an alternative to the static
// import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { addMarkers, ensureAdvisor, isPersonPrompt, recordLeadReport, restampLeadReport, swapBound } from '../hooks/advisor'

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

// B-95 (held-BLOCKED rule): a BLOCKED report from one lead stays held at the current
// mainSpawnSeq unless that same lead reports again, another lead reports BLOCKED, or
// main spawns.
const heldState = (extra: any = {}): any => validState([], { lastLeadReport: REPORT, ...extra })

test('B-95 recordLeadReport: the same lead reports again, clean -> the held report is replaced', () => {
  const next = recordLeadReport(heldState(), { agentId: 'a1', subagentType: 'coding-lead', text: 'Summary\nAll slices done' })
  expect(next.lastLeadReport).toEqual({ agentId: 'a1', subagentType: 'coding-lead', blocked: false, mainSpawnSeq: 4 })
})

test('B-95 recordLeadReport: another lead reports clean -> the held BLOCKED report is kept', () => {
  const s = heldState()
  expect(recordLeadReport(s, { agentId: 'b2', subagentType: 'test-lead', text: 'TEST-STATUS: READY' })).toEqual(s)
})

test('B-95 recordLeadReport: another lead reports BLOCKED -> the held report is replaced', () => {
  const next = recordLeadReport(heldState(), { agentId: 'b2', subagentType: 'test-lead', text: 'TEST-STATUS: BLOCKED\nBLOCKED: S3' })
  expect(next.lastLeadReport).toEqual({ agentId: 'b2', subagentType: 'test-lead', blocked: true, mainSpawnSeq: 4 })
})

test('B-95 recordLeadReport: main spawned since the held report -> another lead\'s clean report replaces it', () => {
  const s = heldState({ mainSpawnSeq: 5 })
  const next = recordLeadReport(s, { agentId: 'b2', subagentType: 'test-lead', text: 'TEST-STATUS: READY' })
  expect(next.lastLeadReport).toEqual({ agentId: 'b2', subagentType: 'test-lead', blocked: false, mainSpawnSeq: 5 })
})

// B-108 (isPersonPrompt): a `drop` of undefined on the result does not refuse the prompt.
test('B-108 isPersonPrompt: a composer prompt with result drop undefined -> true', () => {
  expect(isPersonPrompt({ origin: { kind: 'composer' } }, { text: 'x', drop: undefined })).toBe(true)
})

test('B-108 isPersonPrompt: a composer prompt with result drop "refused" -> false', () => {
  expect(isPersonPrompt({ origin: { kind: 'composer' } }, { text: 'x', drop: 'refused' })).toBe(false)
})

// B-195 and B-145 (addMarkers): a later copy of an entry fills in endedAt, in the same
// batch or from an earlier-stored marker, and the 200-marker cap keeps the filled-in one.
const noEnded = (id: string): any => ({ id, loop: 'loop-1', turnId: 't1', stepIndex: 0, requestSeq: 1, reason: 'unclassified', startedAt: 10 })
const withEnded = (id: string): any => ({ ...noEnded(id), endedAt: 20 })

test('B-195 addMarkers: the same id twice in one batch, the later copy with endedAt -> one marker with endedAt', () => {
  const next = addMarkers(validState([]), [noEnded('a'), withEnded('a')])
  expect(next.markers).toEqual([withEnded('a')])
})

test('B-195 addMarkers: a stored marker without endedAt and a batch copy with endedAt -> one marker with endedAt', () => {
  const next = addMarkers(validState([noEnded('a')]), [withEnded('a')])
  expect(next.markers).toEqual([withEnded('a')])
})

test('B-145 addMarkers: filling in the 200th stored marker keeps 200 markers and sets its endedAt', () => {
  const stored = Array.from({ length: 199 }, (_, i) => marker(i + 1))
  const next = addMarkers(validState([...stored, noEnded('last')]), [withEnded('last')])
  expect(next.markers.length).toBe(200)
  expect(next.markers[199]).toEqual(withEnded('last'))
  expect(next.markers[0]).toEqual(marker(1))
})

// B-258 (restampLeadReport): a held report is restamped to the current mainSpawnSeq only
// when the spawn sequence the caller observed still equals the state's mainSpawnSeq.
test('B-258 row 6: restampLeadReport with held {a1, blocked, seq 4}, state mainSpawnSeq 6 and spawnSeq 6 -> the state is unchanged', () => {
  const s = heldState({ mainSpawnSeq: 6 })
  expect(restampLeadReport(s, 'a1', 6)).toEqual(s)
})

test('B-258 row 7: restampLeadReport with held {a1, blocked, seq 4}, state mainSpawnSeq 5 and spawnSeq 5 -> lastLeadReport.mainSpawnSeq is 5', () => {
  const next = restampLeadReport(heldState({ mainSpawnSeq: 5 }), 'a1', 5)
  expect(next.lastLeadReport?.mainSpawnSeq).toBe(5)
})
