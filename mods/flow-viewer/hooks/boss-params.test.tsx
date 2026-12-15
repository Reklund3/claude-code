// Input-space tests for the flow-viewer Boss row and the dock-width request:
// B-20 and B-21 (the $.ui.open call), B-24 and B-25 (the Boss row across turn
// events), B-30 and B-32..B-34 and B-36 (the Boss row across direct children's
// spawns, reports and a hot reload). Written before the implementation exists. The
// harness and helpers come from hooks/harness.ts, with this file's own engine-side
// stubs for turn.start, turn.complete, agent.list, agent.spawn and agent.report,
// and 'Boss' among the row labels.
import { expect, test } from 'claude-code/testing'
import { PANE_ID, PANE_TITLE, baseHarness, start, eachSurface, findKey, textOf, rowTextOf } from './harness'

const ENGINE_TEXT = 'engine answer'
const MAIN_TURN = 'turn-main-1'
const SUB_TURN = 'turn-sub-1'
const LABELS = ['Session name', 'Boss']

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h` records what the mod called and holds what the test lets the
// engine answer (session id, root agent, the open panes).
function harness($: any, on: any) {
  const h = baseHarness($, on)
  // What $.agent.list() lists, and what $.agent.spawn answers.
  h.agents = [] as any[]
  h.agentListDeny = undefined as string | undefined
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any

  on('ui.status', (_: any, e: any) => {
    h.order.push('ui.status')
    h.statuses.push(e.text)

    return { value: undefined }
  })

  // The engine's answers to the turn events: turn.start echoes the turn id,
  // turn.complete resolves to the engine's { text }. The kit accepts
  // turn.start and turn.complete answers only as the
  // event's own result (no `{ value }` wrapper): the wrapper is refused with
  // "returned no { turnId }" / "returned no { text }".
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: ENGINE_TEXT }))
  // agent.list answers with the { value } wrapper; agent.spawn and agent.report
  // answer with the event's own result, as the turn stubs do.
  on('agent.list', () => h.agentListDeny ? { deny: h.agentListDeny } : { value: h.agents.slice() })
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))

  return h
}

// The text of the row that carries `label` (see rowTextOf in harness.ts).
const rowText = (tree: any, label: string) => rowTextOf(LABELS, tree, label)

// What the mod asked the engine to open, with the keys the contract forbids.
function expectDockRequest(call: any) {
  expect(call).toMatchObject({
    id: PANE_ID,
    title: PANE_TITLE,
    closeOnEscape: true,
    columns: 96,
  })
}

// Scenario Outline: Every open of the pane requests a dock width      (B-20)
const OPEN_STATE_ROWS = [
  { state: 'the session just started' },
  { state: 'the person closed it after an open' },
] as const

for (const row of OPEN_STATE_ROWS) {
  test(`B-20 Every open of the pane requests a dock width [${row.state}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    if (row.state === 'the person closed it after an open') {
      await h.run()
      h.personCloses()
    }
    const before = h.opens.length

    await h.run()

    expect(h.opens).toHaveLength(before + 1)
    expectDockRequest(h.opens[h.opens.length - 1])
  })
}

// Scenario Outline: The width request does not depend on the layout   (B-21)
const LAYOUT_ROWS = [
  { fs: true, cols: 120 },
  { fs: false, cols: 80 },
] as const

for (const row of LAYOUT_ROWS) {
  test(`B-21 The width request does not depend on the layout [isFullscreen ${row.fs} | columns ${row.cols}]`, async ($, on) => {
    const h = harness($, on)
    await start($)

    await h.run({ isFullscreen: row.fs, columns: row.cols })

    expect(h.opens).toHaveLength(1)
    expect(h.opens[0]).toMatchObject({ columns: 96, closeOnEscape: true })
    const keys = Object.keys(h.opens[0])
    expect(keys).not.toContain('placement')
    expect(keys).not.toContain('focus')
    expect(keys).not.toContain('rows')
  })
}

// The Boss row, drawn on each surface.
async function expectBoss($: any, word: 'idle' | 'working', phase: string) {
  const other = word === 'idle' ? 'working' : 'idle'
  await eachSurface($, (tree, surface) => {
    const row = rowText(tree, 'Boss')
    const at = `${phase} (${surface})`
    expect(`${at}: Boss row present = ${row.includes('Boss')}`).toBe(`${at}: Boss row present = true`)
    expect(`${at}: Boss row reads ${word} = ${row.includes(word)}`).toBe(`${at}: Boss row reads ${word} = true`)
    expect(`${at}: Boss row reads ${other} = ${row.includes(other)}`).toBe(`${at}: Boss row reads ${other} = false`)
  })
}

const mainStart = ($: any) => $.turn.start({ text: 'hello', turnId: MAIN_TURN })
const turnEnd = ($: any, extra: any) =>
  $.turn.complete({
    answer: 'a',
    durationMs: 5,
    isAborted: extra.reason === 'aborted',
    turnId: MAIN_TURN,
    ...extra,
  })

// Scenario Outline: A main-loop turn end returns the Boss row to "idle" (B-24)
const END_ROWS = [
  { reason: 'answer', boss: 'idle', extra: {} },
  { reason: 'aborted', boss: 'idle', extra: {} },
  {
    reason: 'refusal',
    boss: 'idle',
    extra: { refusal: { category: null, explanation: null } },
  },
  { reason: 'error', boss: 'idle', extra: {} },
] as const

for (const row of END_ROWS) {
  test(`B-24 A main-loop turn end returns the Boss row to idle [reason ${row.reason} -> ${row.boss}]`, async ($, on) => {
    const h = harness($, on)
    h.agents = [] // Given $.agent.list() lists no agent
    await start($)

    await mainStart($)
    await expectBoss($, 'working', 'after turn.start')

    const result = await turnEnd($, { reason: row.reason, ...row.extra })

    await expectBoss($, row.boss, `after turn.complete ${row.reason}`)
    expect(result).toEqual({ text: ENGINE_TEXT })
  })
}

// Scenario Outline: Subagent turns never change the Boss row         (B-25)
const SUBAGENT_ROWS = [
  { before: 'idle', event: 'turn.start' },
  { before: 'working', event: 'turn.complete' },
] as const

for (const row of SUBAGENT_ROWS) {
  test(`B-25 Subagent turns never change the Boss row [${row.before} | ${row.event}]`, async ($, on) => {
    harness($, on)
    await start($)
    if (row.before === 'working') await mainStart($)
    await expectBoss($, row.before, 'before the subagent event')

    if (row.event === 'turn.start') {
      await $.turn.start({ text: 'sub', turnId: SUB_TURN, agentId: 'a1' })
    } else {
      await $.turn.complete({
        answer: 'a',
        durationMs: 5,
        isAborted: false,
        turnId: SUB_TURN,
        agentId: 'a1',
        reason: 'answer',
      })
    }

    await expectBoss($, row.before, `after subagent ${row.event}`)
  })
}


// ---- Direct children of the Boss: spawns, reports, hot reload ----

const REPORT_TEXT = 'the child report'

// An $.agent.list() entry with every field AgentInfo requires.
function agentInfo(id: string, over: any = {}) {
  return {
    id,
    description: 'a child',
    type: 'general-purpose',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'a child',
    startTime: 0,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...over,
  }
}

// The main loop (no parentAgentId) spawns `agentId`; the engine answers it.
function spawnAs(h: any, $: any, agentId: string) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'work' })
}

// A spawn under `parentAgentId`, answered `agentId`.
function spawnUnder(h: any, $: any, parentAgentId: string, agentId: string) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'work', parentAgentId })
}

function report($: any, agentId: string, status: string, parentAgentId?: string) {
  return $.agent.report({
    agentId,
    ...(parentAgentId === undefined ? {} : { parentAgentId }),
    subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' },
    status,
    text: REPORT_TEXT,
  })
}

const subTurnEnd = ($: any, agentId: string) =>
  $.turn.complete({
    answer: 'a',
    durationMs: 5,
    isAborted: false,
    turnId: SUB_TURN,
    agentId,
    reason: 'answer',
  })

// Boss spawned bg-1 (running), and its own turn ran and ended: the row works
// because the child does.
async function bossWithRunningChild($: any, h: any) {
  await start($)
  await spawnAs(h, $, 'bg-1')
  h.agents = [agentInfo('bg-1')]
  await mainStart($)
  await turnEnd($, { reason: 'answer' })
  await expectBoss($, 'working', 'precondition: Boss turn ended, bg-1 running')
}

// Scenario Outline: The child's report returns the row to idle       (B-30)
for (const status of ['completed', 'failed', 'stopped'] as const) {
  test(`B-30 The child's report returns the row to idle [status ${status}]`, async ($, on) => {
    const h = harness($, on)
    await bossWithRunningChild($, h)

    h.agents = []
    const result = await report($, 'bg-1', status)

    await expectBoss($, 'idle', `after bg-1 report ${status}`)
    expect(result).toEqual({ text: REPORT_TEXT })
  })
}

// Scenario Outline: Events that do not end a direct child leave the row working
// (B-32)
const NOT_ENDING_ROWS = [
  {
    event: 'turn.complete with agentId bg-1',
    fire: ($: any, _h: any) => subTurnEnd($, 'bg-1'),
  },
  {
    event: 'agent.spawn with parentAgentId bg-1 resolves n-1',
    fire: ($: any, h: any) => spawnUnder(h, $, 'bg-1', 'n-1'),
  },
  {
    event: 'agent.report of n-1 under parentAgentId bg-1',
    fire: ($: any, _h: any) => report($, 'n-1', 'completed', 'bg-1'),
  },
] as const

for (const row of NOT_ENDING_ROWS) {
  test(`B-32 Events that do not end a direct child leave the row working [${row.event}]`, async ($, on) => {
    const h = harness($, on)
    await bossWithRunningChild($, h)

    await row.fire($, h)

    await expectBoss($, 'working', `after ${row.event}`)
  })
}

// Scenario Outline: Spawns that are not boss's live children never light the
// row                                                                 (B-33)
const NOT_CHILD_ROWS = [
  {
    spawn: 'agent.spawn with parentAgentId x-1 resolves n-1',
    fire: ($: any, h: any) => spawnUnder(h, $, 'x-1', 'n-1'),
  },
  {
    spawn: 'agent.spawn with no parentAgentId is denied',
    fire: async ($: any, h: any) => {
      h.spawnAnswer = { deny: 'no' }
      // A denial may resolve to { deny } or reject; the row is read either way.
      await $.agent.spawn({ prompt: 'work' }).catch(() => undefined)
    },
  },
] as const

for (const row of NOT_CHILD_ROWS) {
  test(`B-33 Spawns that are not boss's live children never light the row [${row.spawn}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await expectBoss($, 'idle', 'before the spawn')

    await row.fire($, h)

    await expectBoss($, 'idle', `after ${row.spawn}`)
  })
}

// Scenario Outline: A hot reload rebuilds the children from $.agent.list()
// (B-34)
const RELOAD_ROWS = [
  { listing: 'bg-1 running, no parent', agents: [agentInfo('bg-1')], boss: 'working' },
  { listing: 'bg-1 waiting, no parent', agents: [agentInfo('bg-1', { status: 'waiting' })], boss: 'working' },
  { listing: 'bg-1 completed, no parent', agents: [agentInfo('bg-1', { status: 'completed', taskStatus: 'completed' })], boss: 'idle' },
  { listing: 'no agent', agents: [], boss: 'idle' },
  { listing: 'bg-2 running, no parent, bg-1 absent', agents: [agentInfo('bg-2')], boss: 'working' },
  { listing: 'n-1 running under bg-1, bg-1 absent', agents: [agentInfo('n-1', { parentId: 'bg-1' })], boss: 'idle' },
  { listing: 'tm-1 teammate running, no parent', agents: [agentInfo('tm-1', { kind: 'in_process_teammate' })], boss: 'idle' },
  { listing: 'bg-1 idle, no parent', agents: [agentInfo('bg-1', { status: 'idle' })], boss: 'idle' },
] as const

for (const row of RELOAD_ROWS) {
  test(`B-34 A hot reload rebuilds the children from $.agent.list() [${row.listing} -> ${row.boss}]`, async ($, on) => {
    const h = harness($, on)
    await bossWithRunningChild($, h)

    // The module hot-reloads: session.start runs again, $.state is kept.
    h.agents = row.agents.slice()
    await start($)

    await expectBoss($, row.boss, `after the hot reload with ${row.listing}`)
  })
}

// Scenario Outline: A main-loop turn end drops ended children and adds none
// (B-36)
const TURN_END_ROWS = [
  { listing: 'bg-1 completed', agents: [agentInfo('bg-1', { status: 'completed', taskStatus: 'completed' })], boss: 'idle' },
  { listing: 'no agent', agents: [], boss: 'idle' },
  {
    listing: 'bg-1 completed and bg-2 running, no parent',
    agents: [agentInfo('bg-1', { status: 'completed', taskStatus: 'completed' }), agentInfo('bg-2')],
    boss: 'idle',
  },
  { listing: 'bg-1 running, no parent', agents: [agentInfo('bg-1')], boss: 'working' },
  { listing: 'bg-1 idle', agents: [agentInfo('bg-1', { status: 'idle' })], boss: 'idle' },
] as const

for (const row of TURN_END_ROWS) {
  test(`B-36 A main-loop turn end drops ended children and adds none [${row.listing} -> ${row.boss}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawnAs(h, $, 'bg-1')
    h.agents = [agentInfo('bg-1')]
    await mainStart($)
    await expectBoss($, 'working', 'precondition: Boss turn running')

    // No report was heard; the listing is what the engine now says.
    h.agents = row.agents.slice()
    await turnEnd($, { reason: 'answer' })

    await expectBoss($, row.boss, `after turn.complete with ${row.listing}`)
  })
}

// ---- The Boss card's working word is computed at draw time from the listing ----

// Scenario: The Boss card reads idle when its background child ended without a
// report (F3)
test('The Boss card reads idle when its background child ended without a report', async ($, on) => {
  const h = harness($, on)
  await bossWithRunningChild($, h)

  // No report and no turn event was heard; the listing shows bg-1 killed.
  h.agents = [agentInfo('bg-1', { status: 'killed', taskStatus: 'killed' })]

  await expectBoss($, 'idle', 'after the listing shows bg-1 killed')
})

// Scenario: The Boss card keeps a tracked child when the listing fails
// (regression guard; B-35 covers the reload case)
test('The Boss card keeps a tracked child when the listing fails', async ($, on) => {
  const h = harness($, on)
  await bossWithRunningChild($, h)

  // The listing fails while the pane is drawn: the tracked ids are the fallback.
  h.agentListDeny = 'the listing is unavailable'

  await expectBoss($, 'working', 'after the listing fails')
})

// Scenario: An idle child reads idle, and so does the Boss card (F10)
test('An idle child reads idle, and so does the Boss card', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' }
  await $.agent.spawn({ prompt: 'work', subagentType: 'general-purpose' } as any)
  h.agents = [agentInfo('bg-1')]
  await mainStart($)
  await turnEnd($, { reason: 'answer' })
  await expectBoss($, 'working', 'precondition: Boss turn ended, bg-1 running')

  h.agents = [agentInfo('bg-1', { status: 'idle' })]

  // Boss part (regression guard: the Boss already treats idle as inactive).
  await expectBoss($, 'idle', 'after the listing shows bg-1 idle')
  // Card part (EXPECTED-RED until the child card reads the live idle status).
  // The card draws `<type> · <status>` at the left of its bottom border.
  await eachSurface($, (tree, surface) => {
    const card = findKey(tree, 'card-bg-1')
    const lines = card ? textOf(card).split('\n') : []
    const bottom = lines[lines.length - 1] ?? ''
    const reads = bottom.startsWith('╰─ general-purpose · idle ')
    expect(`(${surface}): child card bottom border reads "general-purpose · idle" = ${reads}`)
      .toBe(`(${surface}): child card bottom border reads "general-purpose · idle" = true`)
  })
})

// Scenario Outline: The Boss card counts idle children as open but not busy (B-254)
// Rows 1 and 2 are the "bg-1 idle" rows of RELOAD_ROWS (B-34) and TURN_END_ROWS (B-36).

// bg-1 is spawned, the listing shows it idle, and the main turn starts and ends.
async function bossWithIdleChildAtTurnEnd($: any, h: any) {
  await start($)
  await spawnAs(h, $, 'bg-1')
  h.agents = [agentInfo('bg-1', { status: 'idle' })]
  await mainStart($)
  await turnEnd($, { reason: 'answer' })
}

test('B-254 row 3: bg-1 idle at a main turn end, then the listing is refused at draw -> the Boss card reads working', async ($, on) => {
  const h = harness($, on)
  await bossWithIdleChildAtTurnEnd($, h)

  // The listing is refused while the pane is drawn: the tracked ids are the
  // fallback, and the idle child is still tracked (idle is open work).
  h.agentListDeny = 'the listing is unavailable'

  await expectBoss($, 'working', 'after the listing is refused with bg-1 idle and tracked')
})

test('B-254 row 4: bg-1 idle at a main turn end, then bg-1 reports completed and the listing is refused -> the Boss card reads idle', async ($, on) => {
  const h = harness($, on)
  await bossWithIdleChildAtTurnEnd($, h)

  // The report removes bg-1 from the tracked set.
  h.agents = [agentInfo('bg-1', { status: 'completed', taskStatus: 'completed' })]
  await report($, 'bg-1', 'completed')
  h.agentListDeny = 'the listing is unavailable'

  await expectBoss($, 'idle', 'after bg-1 reported completed and the listing is refused')
})
