// Tests for flow-viewer "hide completed": a completed attempt, a finished
// slice and a completed role line hide from the pipeline section of the pane
// (B-146 to B-155, B-157 to B-159, B-162, B-184, B-188, B-189, B-191, B-192).
//
// Written before the feature exists. `claude plugin test <folder>` loads the
// plugin under test from its manifest (hooks/register.tsx through
// hooks/hooks.json), so this file imports nothing of the mod. Every test drives
// the mod through the engine's own events (agent.spawn, agent.report,
// turn.step, turn.complete, session.start) and reads the drawn pane.
//
// Conventions: "the lead" is coding-lead "cl-1", spawned top-level with a name
// and no TaskCreate, so its role key is "main|coding-lead#1"; its coders are
// spawned with parentAgentId "cl-1". "Hidden" means the drawn pane tree has no
// node keyed so. "The role line" is the first Text of a role node, without its
// leading spaces. The agent listing names no agent unless a test sets
// `h.agents`. Reconciliation runs only on a hot reload (a second
// `$.session.start`) or when a main-loop turn completes (no agentId).
//
// Behaviors with an input space belong to parameter-tester (B-156 and the
// hide-completed-params file); this file holds the one case each scenario
// names. Rows whose Given is the stopped state that B-156 / B-186 row 2 set up
// assert that state first, so they show the override the scenario names and
// not a status a report or a resume sets whether or not anything was stopped.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, cardLine, elems, eachSurface, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000
const WIDE = paneProps(120)
const MAIN_TURN = 't-main'

// A specialist card under a lead is at depth 2: columns - 2 * LANE wide (40 columns by default, 60 for paneProps(60)).
const SPECIALIST_WIDTH = 40 - 2 * LANE
const WIDE_SPECIALIST_WIDTH = 60 - 2 * LANE

const DONE_LABEL = 'before-done checkpoint (inferred)'

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agentType = 'boss'
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.stepCount = 0
  h.stepResult = undefined as any

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  // The model's end of a step: no chunks, then the result the test set.
  on('turn.step', async function* () {
    return h.stepResult
  })

  return h
}

async function world($: any, on: any) {
  const h = harness($, on)
  await start($)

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

// The lead, spawned top-level with a name and no TaskCreate: "main|coding-lead#1".
function spawnLead($: any, h: any, agentId = 'cl-1') {
  return spawn($, h, agentId, { subagentType: 'coding-lead', description: 'implement', name: agentId })
}

function spawnCoder($: any, h: any, agentId: string, description: string, lead = 'cl-1') {
  return spawn($, h, agentId, { subagentType: 'coder', parentAgentId: lead, description })
}

function leadReports($: any, text: string, status: 'completed' | 'failed' = 'completed', agentId = 'cl-1') {
  return report($, agentId, status, text, { subagentType: 'coding-lead' })
}

function spawnTestLead($: any, h: any, agentId = 'tl-1') {
  return spawn($, h, agentId, { subagentType: 'test-lead', description: 'tests', name: agentId })
}

function spawnWriter($: any, h: any, agentId: string, description: string, lead = 'tl-1') {
  return spawn($, h, agentId, { subagentType: 'test-writer', parentAgentId: lead, description })
}

function writerReports($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string) {
  return report($, agentId, status, text, { subagentType: 'test-writer' })
}

// One entry of $.agent.list() as the engine lists a local agent.
function agentInfo(id: string, type: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type,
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

const listedLead = (name = 'cl-1') => agentInfo(name, 'coding-lead', { name })
const listedCoder = (id: string, description: string, lead = 'cl-1') => agentInfo(id, 'coder', { parentId: lead, description, label: description })

// A main-loop turn completes: the pipeline is reconciled with the listing.
function mainTurnComplete($: any) {
  return $.turn.complete({
    answer: 'done',
    durationMs: 1,
    isAborted: false,
    reason: 'answer',
    turnId: MAIN_TURN,
  })
}

// One model request: the stream is read to its end and the result is what the
// last `next()` hands back (`done: true`): the kit's own stream has no `.result`.
// A step with no `agentId` is the main loop's.
async function step($: any, h: any, uses: any[], agentId?: string) {
  const index = h.stepCount
  h.stepCount += 1
  h.stepResult = {
    turnId: 't-1',
    index,
    answer: '',
    toolUses: [],
    serverToolUses: uses,
    stopReason: 'end_turn',
    usage: null,
  }
  const stream = $.turn.step({
    turnId: 't-1',
    index,
    model: 'test-model',
    messageCount: 1,
    ...(agentId === undefined ? {} : { agentId }),
  })
  for (;;) {
    const next = await stream.next()
    if (next.done) return next.value
  }
}

const adv = (id: string) => ({ id, name: 'advisor', input: {}, startedAt: 1000, endedAt: 2000 })

// ---- Reading the drawn pane ----

const has = (tree: any, key: string) => findKey(tree, key) !== undefined

function cardLines(tree: any, id: string): string[] {
  const card = findKey(tree, `card-${id}`)
  return card ? textOf(card).split('\n') : []
}

// The bottom border of a card: `╰─ <type> · <status> ─…─╯`.
function bottomOf(tree: any, id: string): string {
  const lines = cardLines(tree, id)

  return lines[lines.length - 1] ?? ''
}

// The first Text of a role or slice node, without its leading spaces: the node's
// own line, not the lines of the nodes under it.
function lineOf(tree: any, key: string): string {
  const node = findKey(tree, key)
  if (!node) return ''
  const first = elems(node)[0]

  return first ? textOf(first).trimStart() : ''
}

const roleLine = (tree: any, key: string) => lineOf(tree, `role-${key}`)
const sliceLine = (tree: any, key: string) => lineOf(tree, `slice-${key}`)
const sliceText = (tree: any, key: string) => textOf(findKey(tree, `slice-${key}`))

const LEAD = 'main|coding-lead#1'
const TLEAD = 'main|test-lead#1'
const slice = (id: string, role = LEAD) => `${role}|${id}`

const NOT_MAIN_NODE = /^(role|plan|slice|attempt|card|branch)-/

// The text of a drawn tree less every subtree whose key names a pipeline or
// card node: what is left belongs to the main loop.
function mainText(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  if (typeof node.props?.key === 'string' && NOT_MAIN_NODE.test(node.props.key)) return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(mainText).join('')
}

const MARKER = /advisor(?: x\d+)? · (?:blocked-slice checkpoint \(inferred\)|before-done checkpoint \(inferred\)|unclassified)(?: · no result)?/g

// The advisor markers the pane shows for the main loop, in order.
const mainMarkers = (tree: any): string[] => mainText(tree).match(MARKER) ?? []

// ---- B-146 to B-155: a finished attempt and slice hide ----

test('B-146 A completed attempt and its finished slice are hidden', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  await report($, 'c-1', 'completed', 'done')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S1')}`)).toBe(false)
    expect(has(tree, 'attempt-c-1')).toBe(false)
    expect(has(tree, `role-${LEAD}`)).toBe(true)
  })
})

test('B-147 A retry after card expiry attaches to its hidden slice', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)
  await spawnLead($, h)
  await spawnCoder($, h, 'a1', 'S3: parse header')
  await report($, 'a1', 'completed', 'done')

  await clock.advance(10_000)
  await eachSurface($, tree => {
    expect(has(tree, 'card-a1')).toBe(false)
  })

  await spawnCoder($, h, 'a2', 'S3: parse header')

  await eachSurface($, tree => {
    expect(sliceLine(tree, slice('S3'))).toBe('slice S3 · retried x2')
    expect(sliceText(tree, slice('S3'))).toContain('#2 coder disp a2 · running')
    expect(has(tree, 'attempt-a1')).toBe(false)
    // Row 2 carries the slice and the attempt; type and status sit at the bottom-left.
    expect(cardLines(tree, 'a2')[1]).toBe(cardLine('S3 · #2 · parse header', SPECIALIST_WIDTH))
    expect(bottomOf(tree, 'a2').slice(0, 20)).toBe('╰─ coder · running ─')
  })
})

test('B-150 A failed attempt stays beside its running retry', async ($, on) => {
  const h = await world($, on)
  await spawnTestLead($, h)
  await spawnWriter($, h, 'b1', 'T1: parse')
  await writerReports($, 'b1', 'failed', 'error')
  await spawnWriter($, h, 'b2', 'T1: parse')

  await eachSurface($, tree => {
    expect(sliceLine(tree, slice('T1', TLEAD))).toContain('retried x2')
    const text = sliceText(tree, slice('T1', TLEAD))
    expect(text).toContain('#1 test-writer disp b1 · failed')
    expect(text).toContain('#2 test-writer disp b2 · running')
  })
})

test('B-151 A slice whose retry completed hides with its failed attempt, and a later retry still numbers on', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'a1', 'S3: parse')
  await report($, 'a1', 'failed', 'error')
  await spawnCoder($, h, 'a2', 'S3: parse')
  await report($, 'a2', 'completed', 'done')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S3')}`)).toBe(false)
  })

  await spawnCoder($, h, 'a3', 'S3: parse')

  await eachSurface($, tree => {
    const text = sliceText(tree, slice('S3'))
    expect(text).toContain('#3 coder disp a3 · running')
    expect(text).toContain('#1 coder disp a1 · failed')
    expect(has(tree, 'attempt-a2')).toBe(false)
  })
})

test('B-152 A blocked slice shows its line and every attempt', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'a1', 'S3: parse')
  await report($, 'a1', 'completed', 'done')
  await spawnCoder($, h, 'a2', 'S3: parse')
  await report($, 'a2', 'completed', 'done')
  await leadReports($, 'Summary\nBLOCKED: S3 - failed twice')

  await eachSurface($, tree => {
    expect(sliceLine(tree, slice('S3'))).toBe('slice S3 · BLOCKED')
    const text = sliceText(tree, slice('S3'))
    expect(text).toContain('#1 coder disp a1 · superseded')
    expect(text).toContain('#2 coder disp a2 · completed')
    expect(has(tree, `role-${LEAD}`)).toBe(true)
  })
})

test('B-153 When a lead completes, its slices hide unless they are blocked', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-3', 'S3: a')
  await report($, 'c-3', 'failed', 'error')
  await spawnCoder($, h, 'c-4', 'S4: b')
  await report($, 'c-4', 'completed', 'done')
  await spawnCoder($, h, 'c-5', 'S5: c')
  await report($, 'c-5', 'failed', 'error')
  await leadReports($, 'BLOCKED: S3')

  await eachSurface($, tree => {
    expect(sliceLine(tree, slice('S3'))).toBe('slice S3 · BLOCKED')
    expect(sliceText(tree, slice('S3'))).toContain('#1 coder disp c-3 · failed')
    expect(has(tree, `slice-${slice('S4')}`)).toBe(false)
    expect(has(tree, `slice-${slice('S5')}`)).toBe(false)
    expect(has(tree, `role-${LEAD}`)).toBe(true)
  })
})

test('B-154 An attempt still running keeps its slice and its role visible after its lead completes', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-6', 'S6: d')
  await leadReports($, 'Summary')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S6')}`)).toBe(true)
    expect(sliceText(tree, slice('S6'))).toContain('#1 coder disp c-6 · running')
    expect(has(tree, `role-${LEAD}`)).toBe(true)
  })
})

test('B-155 A completed lead with an unmatched BLOCKED line stays visible while its finished slices hide', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  await report($, 'c-1', 'completed', 'done')
  await leadReports($, 'BLOCKED: S99')

  await eachSurface($, tree => {
    expect(has(tree, `role-${LEAD}`)).toBe(true)
    expect(textOf(findKey(tree, `role-${LEAD}`))).toContain('BLOCKED (unmatched): S99')
    expect(has(tree, `slice-${slice('S1')}`)).toBe(false)
  })
})

// ---- B-157 to B-159: reconciliation and a stopped attempt ----

test('B-157 An attempt the listing still names as running is not stopped', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  h.agents = [listedLead(), listedCoder('c-1', 'S1: work')]

  await mainTurnComplete($)

  await eachSurface($, tree => {
    expect(sliceText(tree, slice('S1'))).toContain('#1 coder disp c-1 · running')
  })
})

// The state B-156 leaves: the lead is running, coder "c-1" was dispatched as
// "S1: work" and never reported, the listing names "cl-1" as running and not
// "c-1", and a main-loop turn completes.
async function stoppedAttempt($: any, h: any) {
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  h.agents = [listedLead()]
  await mainTurnComplete($)

  await eachSurface($, tree => {
    expect(sliceLine(tree, slice('S1'))).toBe('slice S1 · stopped')
    expect(sliceText(tree, slice('S1'))).toContain('#1 coder disp c-1 · stopped')
  })
}

test('B-158 An attempt stopped by reconciliation hides once its lead completes', async ($, on) => {
  const h = await world($, on)
  await stoppedAttempt($, h)

  await leadReports($, 'Summary')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S1')}`)).toBe(false)
    expect(has(tree, `role-${LEAD}`)).toBe(false)
  })
})

test('B-159 A late report overrides the stopped status from reconciliation', async ($, on) => {
  const h = await world($, on)
  await stoppedAttempt($, h)

  await report($, 'c-1', 'completed', 'SLICE: S1\ndone')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S1')}`)).toBe(false)
  })

  await spawnCoder($, h, 'c-2', 'S1: work')

  await eachSurface($, tree => {
    expect(sliceText(tree, slice('S1'))).toContain('#2 coder disp c-2 · running')
    expect(has(tree, 'attempt-c-1')).toBe(false)
  })
})

// ---- B-162: an advisor marker keeps a completed attempt row visible ----

test('B-162 An advisor marker keeps a completed attempt row visible', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S3: parse')
  await step($, h, [adv('adv-1')], 'c-1')
  await report($, 'c-1', 'completed', 'done')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('S3')}`)).toBe(true)
    const attempt = findKey(tree, 'attempt-c-1')
    expect(attempt).toBeDefined()
    expect(textOf(attempt)).toContain('· completed')
    expect(textOf(attempt)).toContain('advisor · unclassified')
  }, WIDE)
})

// ---- B-184: a completed role line hides when nothing under it is shown ----

test('B-184 row 1 A completed architect role line hides', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })

  await eachSurface($, tree => {
    expect(has(tree, 'role-main|architect')).toBe(false)
  })
})

test('B-184 row 2 A completed coding-lead role line hides when its only coder completed', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  await report($, 'c-1', 'completed', 'done')
  await leadReports($, 'Summary')

  await eachSurface($, tree => {
    expect(has(tree, `role-${LEAD}`)).toBe(false)
  })
})

test('B-184 row 3 A completed test-lead role line hides when its only writer completed', async ($, on) => {
  const h = await world($, on)
  await spawnTestLead($, h)
  await spawnWriter($, h, 'w1', 'T1: parse')
  await writerReports($, 'w1', 'completed', 'done')
  await report($, 'tl-1', 'completed', 'TEST-STATUS: READY', { subagentType: 'test-lead' })

  await eachSurface($, tree => {
    expect(has(tree, `role-${TLEAD}`)).toBe(false)
  })
})

// ---- B-188: a late report or a resume overrides a stopped status set by absence ----

// B-186 row 2: main spawned coding-lead "cl-1" with no TaskCreate, "cl-1" has
// not reported, the listing does not name "cl-1", and a main-loop turn
// completes.
async function stoppedLead($: any, h: any) {
  await spawnLead($, h)
  h.agents = []
  await mainTurnComplete($)

  await eachSurface($, tree => {
    expect(roleLine(tree, LEAD)).toBe('coding-lead "cl-1" (no slug) · stopped')
  })
}

test('B-188 row 1 A late completed report hides a lead stopped by absence', async ($, on) => {
  const h = await world($, on)
  await stoppedLead($, h)

  await leadReports($, 'Summary')

  await eachSurface($, tree => {
    expect(has(tree, `role-${LEAD}`)).toBe(false)
  })
})

test('B-188 row 2 A late failed report overrides the stopped status of a lead', async ($, on) => {
  const h = await world($, on)
  await stoppedLead($, h)

  await leadReports($, 'error', 'failed')

  await eachSurface($, tree => {
    expect(roleLine(tree, LEAD)).toBe('coding-lead "cl-1" (no slug) · failed')
  })
})

test('B-188 row 3 A resume overrides the stopped status of a lead', async ($, on) => {
  const h = await world($, on)
  await stoppedLead($, h)

  await spawn($, h, 'cl-1', {
    subagentType: 'coding-lead',
    description: 'implement',
    name: 'cl-1',
    resume: { agentId: 'cl-1' },
  })

  await eachSurface($, tree => {
    expect(roleLine(tree, LEAD)).toBe('coding-lead "cl-1" (no slug) · running')
  })
})

// ---- B-189: a lead that vanished no longer silences the before-done checkpoint ----

// Main is boss. Main dispatched the lead and its coder "c-1" on "S1: work"
// reported completed; the lead has not reported and the listing names no agent.
async function vanishedLead($: any, h: any) {
  await spawnLead($, h)
  await spawnCoder($, h, 'c-1', 'S1: work')
  await report($, 'c-1', 'completed', 'done')
  h.agents = []
}

test('B-189 row 1 After a main-loop turn completes, a vanished lead no longer silences the before-done checkpoint', async ($, on) => {
  const h = await world($, on)
  await vanishedLead($, h)
  await mainTurnComplete($)

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${DONE_LABEL}`])
  }, WIDE)
})

test('B-189 row 2 With no main-loop turn completed, the lead still counts as running and the marker is unclassified', async ($, on) => {
  const h = await world($, on)
  await vanishedLead($, h)

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
  }, WIDE)
})

// ---- B-191 and B-192 ----

test('B-191 A slice-mismatch flag does not keep a completed attempt visible', async ($, on) => {
  const h = await world($, on)
  await spawnTestLead($, h)
  await spawnWriter($, h, 'w1', 'T-02: parse')
  await writerReports($, 'w1', 'failed', 'error')
  await spawnWriter($, h, 'w2', 'T-02b: parse fix')
  await writerReports($, 'w2', 'completed', 'SLICE: T-02 (tw)')

  await eachSurface($, tree => {
    expect(has(tree, `slice-${slice('T-02', TLEAD)}`)).toBe(false)
    expect(has(tree, `slice-${slice('T-02b', TLEAD)}`)).toBe(false)
    expect(cardLines(tree, 'w2')[1]).toBe(cardLine('T-02 · #2 · slice mismatch (T-02b) · parse fix', WIDE_SPECIALIST_WIDTH))
    expect(bottomOf(tree, 'w2').slice(0, 28)).toBe('╰─ test-writer · completed ─')
  }, paneProps(60))
})

test('B-192 Leads without a plan slug follow the same rules', async ($, on) => {
  const h = await world($, on)
  await spawnLead($, h, 'cl-1')
  await spawnCoder($, h, 'c-1', 'S1: first', 'cl-1')
  await report($, 'c-1', 'completed', 'done')
  await leadReports($, 'Summary', 'completed', 'cl-1')
  await spawnLead($, h, 'cl-2')
  await spawnCoder($, h, 'c-2', 'S1: second', 'cl-2')

  await eachSurface($, tree => {
    expect(has(tree, 'role-main|coding-lead#1')).toBe(false)
    const second = findKey(tree, 'role-main|coding-lead#2')
    expect(second).toBeDefined()
    expect(textOf(second)).toContain('(no slug)')
    expect(textOf(second)).toContain('#1 coder disp c-2 · running')
  })
})
