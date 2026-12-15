// Input-space tests for hiding completed work in the flow-viewer pipeline pane:
// B-148 (an unfinished attempt stays visible), B-149 (a failed or stopped
// attempt stays visible), B-156 (an unfinished attempt whose agent left the
// listing is stopped on reconcile), B-160 (attemptShown), B-161 (sliceShown),
// B-185 (roleShown), B-186 (a role whose agent left the listing without a report
// is stopped), B-187 (a role that reported, or that the listing still names, is
// not stopped by absence) and B-190 (a plan header hides only when every role
// under it is hidden). Written before the implementation exists.
//
// ASSUMED SIGNATURES (the contract gives none; they are inferred from the
// Given/When wording and from `sliceStatus(slice, attempts, role)` at
// hooks/pipeline.ts:794). The implementation will export these from
// hooks/pipeline.ts; every one answers a boolean, "is this line drawn":
//
//   attemptShown(attempt: AttemptRecord, slice: SliceRecord, marked: Set<string>): boolean
//   sliceShown(slice: SliceRecord, attempts: Record<string, AttemptRecord>, role: RoleRecord, marked: Set<string>): boolean
//   roleShown(role: RoleRecord, sliceAnswers: boolean[], marked: Set<string>): boolean
//
// `marked` is the set of agentIds of the loops that carry an advisor marker
// ("marked loops"). `sliceAnswers` holds what sliceShown answered for each of the
// role's slices. The predicates are reached as `P.attemptShown(...)` through a
// namespace import, so a missing export fails at call time with the message
// "pipeline.ts does not export <name>" in only the predicate rows, and the other
// tables in this file still run.
//
// Records are built with emptyGraph / recordAgentSpawn / recordAgentReport from
// hooks/pipeline.ts, never hand-faked, except `waiting` and `idle` attempts, which
// no spawn or report can produce: those two statuses are written onto the
// attempt record the spawn returned.
//
// The pane tests copy the harness helpers of hooks/slice-tracking.test.tsx (it is
// not edited) and drive the real pane through `register`. A main-loop turn
// completes with $.turn.complete and no agentId; the session starts again (hot
// reload) with a second start($). "The role line" is the first Text of the role
// node without its leading spaces; "the slice line" the same for a slice node.
//
// Row labels: every Examples row is its own test, named `B-nnn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { baseHarness, elems, eachSurface, findKey, start, textOf } from './harness'
import * as Pipeline from '../hooks/pipeline'
import { emptyGraph, recordAgentReport, recordAgentSpawn } from '../hooks/pipeline'

const P: any = Pipeline
const PROVIDER = { plugin: 'engine', tier: 'core' }
const MAIN_TURN = 'main-turn'
const LEAD_KEY = 'main|coding-lead#1'

// ---- The pane harness (copied from hooks/slice-tracking.test.tsx) ----

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.taskCounter = 0
  h.agentListDeny = undefined as string | undefined

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => (h.agentListDeny ? { deny: h.agentListDeny } : { value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'TaskCreate') {
      h.taskCounter += 1
      return {
        ref: h.taskCounter,
        text: `Created task #${h.taskCounter}`,
        result: {
          task: {
            id: String(h.taskCounter),
            subject: e.subject,
            description: e.description ?? '',
          },
        },
      }
    }
    return { ref: 0, text: 'ok', result: {} }
  })

  return h
}

function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }
  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string, over: any = {}) {
  return $.agent.report({
    agentId,
    subagentType: 'coder',
    provider: PROVIDER,
    status,
    text,
    ...over,
  })
}

function taskCreate($: any, subject: string) {
  return $.tool.call({ tool: 'TaskCreate', subject, description: 'track run' } as any)
}

// The main loop's turn completes: a turn.complete with no agentId.
const mainEnd = ($: any) =>
  $.turn.complete({ answer: 'a', durationMs: 5, isAborted: false, turnId: MAIN_TURN, reason: 'answer' })

// An $.agent.list() entry with every field AgentInfo requires.
function agentInfo(id: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type: 'coder',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'work',
    startTime: 1,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...over,
  }
}

const listedLead = (status: string) =>
  agentInfo('cl-1', { name: 'cl-1', type: 'coding-lead', description: 'implement', label: 'implement', status, startTime: 1 })
const listedCoder = (status: string) =>
  agentInfo('c-1', { parentId: 'cl-1', type: 'coder', description: 'S1: work', label: 'S1: work', status, startTime: 2 })

const show = (surface: string, what: string, value: unknown) => `(${surface}) ${what} = ${JSON.stringify(value)}`

// The first Text of a role or slice node, without its leading spaces.
const lineOf = (node: any): string => (node === undefined ? '(no node)' : textOf(elems(node)[0]).replace(/^ +/, ''))
const attemptLineOf = (slice: any, agentId: string): string => {
  const node = slice === undefined ? undefined : findKey(slice, `attempt-${agentId}`)

  return node === undefined ? '(no node)' : textOf(node).trim()
}

// Leaves the session started with the lead "cl-1" running and the coder "c-1"
// dispatched as "S1: work" (neither has reported).
async function leadWithCoder($: any, h: any) {
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: work' })
}

// ---- B-148 ----
// Scenario Outline: An unfinished attempt stays visible
const B148_ROWS: { listed: string; shown: string }[] = [
  { listed: 'running', shown: 'running' },
  { listed: 'waiting', shown: 'waiting' },
  { listed: 'idle', shown: 'idle' },
  { listed: 'pending', shown: 'running' },
]

B148_ROWS.forEach(({ listed, shown }, at) => {
  test(`B-148 row ${at + 1}: "cl-1" running and "c-1" ${listed} in the listing, hot reload -> slice S1 is shown with "#1 coder disp c-1 · ${shown}"`, async ($, on) => {
    const h = harness($, on)
    await leadWithCoder($, h)
    h.agents = [listedLead('running'), listedCoder(listed)]

    await start($)

    await eachSurface($, (tree, surface) => {
      const slice = findKey(tree, `slice-${LEAD_KEY}|S1`)
      expect(show(surface, 'slice S1 shown', slice !== undefined)).toBe(show(surface, 'slice S1 shown', true))
      expect(show(surface, 'attempt line', attemptLineOf(slice, 'c-1'))).toBe(show(surface, 'attempt line', `#1 coder disp c-1 · ${shown}`))
    })
  })
})

// ---- B-149 ----
// Scenario Outline: A failed or stopped attempt stays visible under a running lead
const B149_ROWS: ('failed' | 'stopped')[] = ['failed', 'stopped']

B149_ROWS.forEach((status, at) => {
  test(`B-149 row ${at + 1}: "c-1" reports ${status} with "error" under a running lead -> the slice reads "slice S1 · ${status}" and shows "#1 coder disp c-1 · ${status}"`, async ($, on) => {
    const h = harness($, on)
    await leadWithCoder($, h)

    await report($, 'c-1', status, 'error')

    await eachSurface($, (tree, surface) => {
      const slice = findKey(tree, `slice-${LEAD_KEY}|S1`)
      expect(show(surface, 'slice line', lineOf(slice))).toBe(show(surface, 'slice line', `slice S1 · ${status}`))
      expect(show(surface, 'attempt line', attemptLineOf(slice, 'c-1'))).toBe(show(surface, 'attempt line', `#1 coder disp c-1 · ${status}`))
    })
  })
})

// ---- B-156 ----
// Scenario Outline: An unfinished attempt whose agent left the listing is stopped
// when the graph is reconciled
const B156_ROWS: { trigger: 'hot reload' | 'main-loop turn complete' }[] = [
  { trigger: 'hot reload' },
  { trigger: 'main-loop turn complete' },
]

B156_ROWS.forEach(({ trigger }, at) => {
  test(`B-156 row ${at + 1}: "cl-1" listed running, "c-1" never reported and not listed, ${trigger} -> the slice reads "slice S1 · stopped" and "#1 coder disp c-1 · stopped"`, async ($, on) => {
    const h = harness($, on)
    await leadWithCoder($, h)
    h.agents = [listedLead('running')]

    if (trigger === 'hot reload') await start($)
    else await mainEnd($)

    await eachSurface($, (tree, surface) => {
      const slice = findKey(tree, `slice-${LEAD_KEY}|S1`)
      expect(show(surface, 'slice line', lineOf(slice))).toBe(show(surface, 'slice line', 'slice S1 · stopped'))
      expect(show(surface, 'attempt line', attemptLineOf(slice, 'c-1'))).toBe(show(surface, 'attempt line', '#1 coder disp c-1 · stopped'))
    })
  })
})

// ---- Records for the predicate tables (B-160, B-161, B-185) ----

type Built = { role: any; slice: any; attempts: Record<string, any>; ids: string[] }

// A coding-lead "cl-1" with one slice "S1" holding one coder attempt per entry of
// `statuses` (oldest first: c-1, c-2, ...). completed/failed/stopped come from
// recordAgentReport; `superseded` is a completed attempt that is not the newest
// one (recomputeSliceAttempts makes it so); running comes from the spawn;
// waiting and idle are written onto the spawned record. `role` and `blocked`
// come from a report of the lead (BLOCKED: S1 marks the slice blocked).
function buildSlice(statuses: string[], role: 'running' | 'completed' | 'stopped', blocked: boolean): Built {
  let graph = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  // A slice exists only through an attempt: "no attempt records" spawns one and
  // takes its record away again below.
  const noRecords = statuses.length === 0
  const ids = (noRecords ? ['c-1'] : statuses).map((_, i) => `c-${i + 1}`)
  ids.forEach(id => {
    graph = recordAgentSpawn(graph, { agentId: id, parentAgentId: 'cl-1', subagentType: 'coder', description: 'S1: work' }).graph
  })
  statuses.forEach((status, i) => {
    const id = ids[i]!
    if (status === 'completed' || status === 'superseded') {
      graph = recordAgentReport(graph, { agentId: id, subagentType: 'coder', status: 'completed', text: 'ok' }).graph
    } else if (status === 'failed' || status === 'stopped') {
      graph = recordAgentReport(graph, { agentId: id, subagentType: 'coder', status, text: 'error' }).graph
    } else if (status === 'waiting' || status === 'idle') {
      graph.attempts[id] = { ...graph.attempts[id]!, status }
    }
  })
  if (blocked || role !== 'running') {
    graph = recordAgentReport(graph, {
      agentId: 'cl-1',
      subagentType: 'coding-lead',
      status: role === 'stopped' ? 'stopped' : 'completed',
      text: blocked ? 'Summary\nBLOCKED: S1' : 'Summary',
    }).graph
  }
  let slice = graph.slices[`${LEAD_KEY}|S1`]!
  let attempts: Record<string, any> = graph.attempts
  if (noRecords) {
    slice = { ...slice, attemptIds: [] }
    attempts = {}
  }
  const got = slice.attemptIds.map((id: string) => attempts[id]!.status)
  expect(`fixture attempt statuses = ${got.join(',')}`).toBe(`fixture attempt statuses = ${statuses.join(',')}`)
  expect(`fixture blocked = ${slice.blocked}, role = ${graph.roles[LEAD_KEY]!.status}`)
    .toBe(`fixture blocked = ${blocked}, role = ${role}`)

  return { role: graph.roles[LEAD_KEY]!, slice, attempts, ids: slice.attemptIds }
}

function needExport(name: string, behavior: string) {
  if (typeof P[name] !== 'function') throw new Error(`pipeline.ts does not export ${name} (${behavior})`)
}

// ---- B-160 ----
// Scenario Outline: attemptShown decides an attempt row from its status, its
// slice and its marker. The attempt under test is the oldest one for
// `superseded` (a slice of "superseded, completed") and the only one otherwise.
const B160_ROWS: { status: string; blocked: boolean; marked: boolean; shown: boolean }[] = [
  { status: 'running', blocked: false, marked: false, shown: true },
  { status: 'waiting', blocked: false, marked: false, shown: true },
  { status: 'idle', blocked: false, marked: false, shown: true },
  { status: 'failed', blocked: false, marked: false, shown: true },
  { status: 'stopped', blocked: false, marked: false, shown: true },
  { status: 'completed', blocked: false, marked: false, shown: false },
  { status: 'superseded', blocked: false, marked: false, shown: false },
  { status: 'completed', blocked: true, marked: false, shown: true },
  { status: 'superseded', blocked: true, marked: false, shown: true },
  { status: 'completed', blocked: false, marked: true, shown: true },
  { status: 'superseded', blocked: false, marked: true, shown: true },
]

B160_ROWS.forEach(({ status, blocked, marked, shown }, at) => {
  test(`B-160 row ${at + 1}: attempt ${status}, slice blocked ${blocked}, marked loops ${marked ? 'contain' : 'do not contain'} its agentId -> attemptShown is ${shown}`, () => {
    needExport('attemptShown', 'B-160')
    // attemptShown takes no role; the report that blocks the slice also completes the lead.
    const built = buildSlice(status === 'superseded' ? ['superseded', 'completed'] : [status], blocked ? 'completed' : 'running', blocked)
    const attempt = built.attempts[built.ids[0]!]
    const loops = new Set<string>(marked ? [attempt.agentId] : ['other-loop'])

    expect(`attemptShown = ${P.attemptShown(attempt, built.slice, loops)}`).toBe(`attemptShown = ${shown}`)
  })
})

// ---- B-161 ----
// Scenario Outline: sliceShown decides a slice line from its attempts, its
// blocked flag, its role and markers
type B161Row = { attempts: string[]; blocked: boolean; role: 'running' | 'completed' | 'stopped'; marked: 'none' | number; shown: boolean }
// `marked` is the index (0-based, oldest first) of the attempt whose agentId is a marked loop.
const B161_ROWS: B161Row[] = [
  { attempts: ['completed'], blocked: false, role: 'running', marked: 'none', shown: false },
  { attempts: ['superseded', 'completed'], blocked: false, role: 'running', marked: 'none', shown: false },
  { attempts: ['failed', 'completed'], blocked: false, role: 'running', marked: 'none', shown: false },
  { attempts: ['failed'], blocked: false, role: 'running', marked: 'none', shown: true },
  { attempts: ['stopped'], blocked: false, role: 'running', marked: 'none', shown: true },
  { attempts: ['failed', 'running'], blocked: false, role: 'running', marked: 'none', shown: true },
  { attempts: ['failed'], blocked: false, role: 'completed', marked: 'none', shown: false },
  { attempts: ['running'], blocked: false, role: 'completed', marked: 'none', shown: true },
  { attempts: ['completed'], blocked: true, role: 'completed', marked: 'none', shown: true },
  { attempts: ['failed'], blocked: false, role: 'stopped', marked: 'none', shown: true },
  { attempts: [], blocked: false, role: 'running', marked: 'none', shown: true },
  { attempts: ['completed'], blocked: false, role: 'running', marked: 0, shown: true },
  { attempts: ['failed', 'completed'], blocked: false, role: 'completed', marked: 0, shown: true },
  { attempts: ['completed'], blocked: false, role: 'stopped', marked: 'none', shown: false },
  { attempts: ['stopped'], blocked: false, role: 'stopped', marked: 'none', shown: true },
]

B161_ROWS.forEach(({ attempts, blocked, role, marked, shown }, at) => {
  const markedSays = marked === 'none' ? 'no marked loop' : `${attempts[marked]!} attempt marked`
  test(`B-161 row ${at + 1}: attempts [${attempts.join(', ') || '(no attempt records)'}], blocked ${blocked}, role ${role}, ${markedSays} -> sliceShown is ${shown}`, () => {
    needExport('sliceShown', 'B-161')
    const built = buildSlice(attempts, role, blocked)
    const loops = new Set<string>(marked === 'none' ? [] : [built.ids[marked]!])

    expect(`sliceShown = ${P.sliceShown(built.slice, built.attempts, built.role, loops)}`).toBe(`sliceShown = ${shown}`)
  })
})

// ---- B-185 ----
// Scenario Outline: roleShown decides a role line
// A role is built with a spawn and one report: an architect for a `STATUS:`
// first line, a test-lead for a `TEST-STATUS:` first line (parseFirstLineStatus
// reads no other pair), a coding-lead otherwise. `BLOCKED: S99` in the report
// matches no slice, so it lands in the role's unmatchedBlocked.
type B185Row = {
  status: 'running' | 'failed' | 'stopped' | 'completed'
  unmatched: boolean
  statusText?: string
  marker: boolean
  slice: boolean
  shown: boolean
}
const B185_ROWS: B185Row[] = [
  { status: 'running', unmatched: false, marker: false, slice: false, shown: true },
  { status: 'failed', unmatched: false, marker: false, slice: false, shown: true },
  { status: 'stopped', unmatched: false, marker: false, slice: false, shown: true },
  { status: 'completed', unmatched: false, marker: false, slice: false, shown: false },
  { status: 'completed', unmatched: true, marker: false, slice: false, shown: true },
  { status: 'completed', unmatched: false, marker: true, slice: false, shown: true },
  { status: 'completed', unmatched: false, marker: false, slice: true, shown: true },
  { status: 'completed', unmatched: false, statusText: 'STATUS: DESIGN', marker: false, slice: false, shown: false },
  { status: 'completed', unmatched: false, statusText: 'TEST-STATUS: READY', marker: false, slice: false, shown: false },
  { status: 'completed', unmatched: false, statusText: 'STATUS: BLOCKED-AMBIGUOUS', marker: false, slice: false, shown: true },
  { status: 'completed', unmatched: false, statusText: 'TEST-STATUS: GAPS', marker: false, slice: false, shown: true },
  { status: 'completed', unmatched: false, statusText: 'TEST-STATUS: BLOCKED', marker: false, slice: false, shown: true },
]

function buildRole({ status, unmatched, statusText }: B185Row) {
  const type = statusText === undefined ? 'coding-lead' : statusText.startsWith('TEST-STATUS:') ? 'test-lead' : 'architect'
  let graph = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'r-1', subagentType: type, ...(type === 'architect' ? {} : { name: 'r-1' }), description: 'work' }).graph
  if (status !== 'running') {
    const body = [statusText ?? 'Summary', ...(unmatched ? ['BLOCKED: S99'] : [])].join('\n')
    graph = recordAgentReport(graph, { agentId: 'r-1', subagentType: type, status, text: body }).graph
  }
  const role = Object.values(graph.roles)[0]!
  expect(`fixture role status = ${role.status}, statusText = ${role.statusText}, unmatched = ${role.unmatchedBlocked?.join(',')}`)
    .toBe(`fixture role status = ${status}, statusText = ${statusText}, unmatched = ${unmatched ? 'S99' : undefined}`)

  return role
}

B185_ROWS.forEach((row, at) => {
  const says = [
    `status ${row.status}`,
    `unmatched BLOCKED ${row.unmatched ? 'S99' : 'none'}`,
    `first line ${row.statusText ?? 'none'}`,
    `${row.marker ? 'one' : 'none'} of its agentIds marked`,
    `${row.slice ? 'one' : 'none'} of its slices answers sliceShown true`,
  ].join(', ')
  test(`B-185 row ${at + 1}: ${says} -> roleShown is ${row.shown}`, () => {
    needExport('roleShown', 'B-185')
    const role = buildRole(row)
    const loops = new Set<string>(row.marker ? [role.agentIds[0]!] : [])
    const answers = row.slice ? [false, true] : [false]

    expect(`roleShown = ${P.roleShown(role, answers, loops)}`).toBe(`roleShown = ${row.shown}`)
  })
})

// ---- B-186 ----
// Scenario Outline: A role whose agent left the listing without a report is
// marked stopped
const B186_ROWS: { type: string; id: string; name?: string; key: string; trigger: 'hot reload' | 'main-loop turn complete'; line: string }[] = [
  { type: 'coding-lead', id: 'cl-1', name: 'cl-1', key: 'main|coding-lead#1', trigger: 'hot reload', line: 'coding-lead "cl-1" (no slug) · stopped' },
  { type: 'coding-lead', id: 'cl-1', name: 'cl-1', key: 'main|coding-lead#1', trigger: 'main-loop turn complete', line: 'coding-lead "cl-1" (no slug) · stopped' },
  { type: 'test-lead', id: 'tl-1', name: 'tl-1', key: 'main|test-lead#1', trigger: 'main-loop turn complete', line: 'test-lead "tl-1" (no slug) · stopped' },
  { type: 'architect', id: 'arch-1', key: 'main|architect', trigger: 'main-loop turn complete', line: 'architect · stopped' },
]

B186_ROWS.forEach(({ type, id, name, key, trigger, line }, at) => {
  test(`B-186 row ${at + 1}: main spawned ${type} "${id}", no report, not listed, ${trigger} -> the role line of "role-${key}" reads '${line}'`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, id, { subagentType: type, description: 'work', ...(name === undefined ? {} : { name }) })
    h.agents = []

    if (trigger === 'hot reload') await start($)
    else await mainEnd($)

    await eachSurface($, (tree, surface) => {
      expect(show(surface, `role line of role-${key}`, lineOf(findKey(tree, `role-${key}`)))).toBe(show(surface, `role line of role-${key}`, line))
    })
  })
})

// ---- B-187 ----
// Scenario Outline: A role that reported, or that the listing still names, is
// not marked stopped by absence. The lead's only coder "c-1" on "S1: work"
// reported completed; then a main-loop turn completes.
type B187Row = {
  history: 'reported completed' | 'reported failed' | 'has not reported'
  listing: 'none' | 'running' | 'waiting' | 'idle' | 'completed' | 'killed'
  outcome: 'hidden' | string
}
const B187_ROWS: B187Row[] = [
  { history: 'reported completed', listing: 'none', outcome: 'hidden' },
  { history: 'reported failed', listing: 'none', outcome: 'coding-lead "cl-1" (no slug) · failed' },
  { history: 'has not reported', listing: 'running', outcome: 'coding-lead "cl-1" (no slug) · running' },
  { history: 'has not reported', listing: 'waiting', outcome: 'coding-lead "cl-1" (no slug) · waiting' },
  { history: 'has not reported', listing: 'idle', outcome: 'coding-lead "cl-1" (no slug) · idle' },
  { history: 'has not reported', listing: 'completed', outcome: 'hidden' },
  { history: 'has not reported', listing: 'killed', outcome: 'coding-lead "cl-1" (no slug) · stopped' },
]

B187_ROWS.forEach(({ history, listing, outcome }, at) => {
  const listingSays = listing === 'none' ? 'names no agent' : `names "cl-1" as ${listing}`
  const outcomeSays = outcome === 'hidden' ? 'the pane has no node "role-main|coding-lead#1"' : `the role line reads '${outcome}'`
  test(`B-187 row ${at + 1}: the lead ${history}, the listing ${listingSays}, a main-loop turn completes -> ${outcomeSays}`, async ($, on) => {
    const h = harness($, on)
    await leadWithCoder($, h)
    await report($, 'c-1', 'completed', 'ok')
    if (history === 'reported completed') await report($, 'cl-1', 'completed', 'Summary', { subagentType: 'coding-lead' })
    if (history === 'reported failed') await report($, 'cl-1', 'failed', 'error', { subagentType: 'coding-lead' })
    h.agents = listing === 'none' ? [] : [listedLead(listing)]

    await mainEnd($)

    await eachSurface($, (tree, surface) => {
      const role = findKey(tree, `role-${LEAD_KEY}`)
      if (outcome === 'hidden') {
        expect(show(surface, 'node role-main|coding-lead#1 present', role !== undefined)).toBe(show(surface, 'node role-main|coding-lead#1 present', false))
      } else {
        expect(show(surface, 'role line', lineOf(role))).toBe(show(surface, 'role line', outcome))
      }
    })
  })
})

// ---- B-190 ----
// Scenario Outline: A plan header hides only when every role under it is hidden.
// TaskCreate ran with subject 'impl: /r | flow-viewer | coding-lead "cl-1"'.
const PLAN_SUBJECT = 'impl: /r | flow-viewer | coding-lead "cl-1"'

const B190_ROWS: { state: string; shown: boolean; setup: ($: any, h: any) => Promise<void> }[] = [
  { state: 'no coding-lead has been spawned yet', shown: true, setup: async () => {} },
  {
    state: 'coding-lead "cl-1" is running',
    shown: true,
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
    },
  },
  {
    state: '"cl-1" ran coder "c-1" on "S1: work", which reported completed, then "cl-1" reported completed with "Summary"',
    shown: false,
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: work' })
      await report($, 'c-1', 'completed', 'ok')
      await report($, 'cl-1', 'completed', 'Summary', { subagentType: 'coding-lead' })
    },
  },
  {
    state: '"cl-1" ran coder "c-1" on "S3: parse", which reported failed, then "cl-1" reported completed with "BLOCKED: S3"',
    shown: true,
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
      await report($, 'c-1', 'failed', 'error')
      await report($, 'cl-1', 'completed', 'BLOCKED: S3', { subagentType: 'coding-lead' })
    },
  },
]

B190_ROWS.forEach(({ state, shown, setup }, at) => {
  test(`B-190 row ${at + 1}: ${state} -> the node "plan-/r|flow-viewer" is ${shown ? 'shown' : 'not shown'}`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await taskCreate($, PLAN_SUBJECT)
    await setup($, h)

    await eachSurface($, (tree, surface) => {
      expect(show(surface, 'node plan-/r|flow-viewer present', findKey(tree, 'plan-/r|flow-viewer') !== undefined))
        .toBe(show(surface, 'node plan-/r|flow-viewer present', shown))
    })
  })
})

// ---- B-252 ----
// Scenario Outline: A running role's line shows its latest agent's listed state.
// TaskCreate ran with subject 'impl: /r | flow-viewer | coding-lead "cl-1"', the
// lead "cl-1" was spawned named "cl-1", the listing is set, then a main-loop turn
// completes.
const PLAN_ROLE_KEY = 'role-/r|flow-viewer|coding-lead'

const B252_ROWS: { listing: string; key: string; line: string; setup: ($: any, h: any) => Promise<void>; afterEnd?: (h: any) => void }[] = [
  {
    listing: 'cl-1 idle',
    key: PLAN_ROLE_KEY,
    line: 'coding-lead "cl-1" · idle',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      h.agents = [listedLead('idle')]
    },
  },
  {
    listing: 'cl-1 pending',
    key: PLAN_ROLE_KEY,
    line: 'coding-lead "cl-1" · running',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      h.agents = [listedLead('pending')]
    },
  },
  {
    listing: 'cl-1 idle at the turn end, then refused at draw',
    key: PLAN_ROLE_KEY,
    line: 'coding-lead "cl-1" · running',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      h.agents = [listedLead('idle')]
    },
    afterEnd: h => {
      h.agentListDeny = 'the listing is unavailable'
    },
  },
  {
    listing: 'architect "arch-1" (no TaskCreate) waiting',
    key: 'role-main|architect',
    line: 'architect · waiting',
    setup: async ($, h) => {
      await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design' })
      h.agents = [agentInfo('arch-1', { type: 'architect', description: 'design', label: 'design', status: 'waiting' })]
    },
  },
  {
    listing: 'cl-1 idle and a later cl-2 (same name) running',
    key: PLAN_ROLE_KEY,
    line: 'coding-lead "cl-1" · running',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      await spawn($, h, 'cl-2', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      h.agents = [listedLead('idle'), { ...listedLead('running'), id: 'cl-2', startTime: 3 }]
    },
  },
]

B252_ROWS.forEach(({ listing, key, line, setup, afterEnd }, at) => {
  test(`B-252 row ${at + 1}: the listing names ${listing}, a main-loop turn completes -> the role line of ${key} reads '${line}'`, async ($, on) => {
    const h = harness($, on)
    await start($)
    if (key === PLAN_ROLE_KEY) await taskCreate($, PLAN_SUBJECT)
    await setup($, h)

    await mainEnd($)
    if (afterEnd !== undefined) afterEnd(h)

    await eachSurface($, (tree, surface) => {
      expect(show(surface, `role line of ${key}`, lineOf(findKey(tree, key)))).toBe(show(surface, `role line of ${key}`, line))
    })
  })
})
