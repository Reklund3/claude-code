// Tests for the flow-viewer mod, phase two: the "Boss" row of the pane, which
// reads "idle" until a main-loop turn starts, "working" while it runs, and
// "idle" again once the module hot-reloads. Turn events never touch the status
// line.
//
// Written before the mod's Boss row exists. `claude plugin test <folder>` loads
// the plugin under test from its manifest (hooks/register.tsx through
// hooks/hooks.json), so this file imports nothing of the mod. Each test hands
// the engine its own `$` and an `on` whose hooks stand beneath the mod: they
// stand for the engine and answer the calls the mod makes (`$.ui.open`,
// `$.ui.panes`, ...) and the turn events the test raises.
//
// The harness and helpers below are copied from hooks/register.test.tsx, with
// engine-side stubs added for turn.start ({ turnId }) and turn.complete
// ({ text }), and 'Boss' in LABELS.
//
// Doubles used by every test (see `harness`):
//   - a hot reload is a second `$.session.start` with `$.state` kept;
//   - the stubs beneath the mod record each turn event that reached the engine,
//     so a test that fires an event can show the event did go through.
import { expect, test } from 'claude-code/testing'

const PLUGIN = 'flow-viewer'
const PANE_ID = 'flow'
const PANE_TITLE = 'Pipeline flow'
const SESSION_ID = '3f2c9a1b-0000-4000-8000-000000000000'
const SURFACES = ['terminal', 'desktop'] as const
const LABELS = ['Session name', 'Root agent', 'Boss']

const PANE_PROPS = {
  title: PANE_TITLE,
  isFocused: false,
  bodyColumns: 40,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
} as const

// The hooks beneath the mod. `h` records what the mod called and holds what the
// test lets the engine answer (session id, root agent, the open panes).
function harness($: any, on: any) {
  const h: any = {
    opens: [] as any[],
    closes: [] as any[],
    statuses: [] as string[],
    registers: [] as any[],
    panes: [] as any[],
    turnStarts: [] as any[],
    turnCompletes: [] as any[],
    agents: [] as any[],
    agentListDeny: undefined as string | undefined,
    spawnIds: [] as string[],
    spawns: [] as any[],
    reports: [] as any[],
    sessionId: SESSION_ID,
    agentType: undefined as string | undefined,
  }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}))

  on('command.register', (_: any, e: any) => {
    h.registers.push({ ...e })

    return { value: { command: e.name } }
  })

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })

  on('ui.open', (_: any, e: any) => {
    h.opens.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)
    h.panes.push({
      id: e.id,
      title: e.title ?? e.id,
      isShown: true,
      isFocused: false,
      isPlaced: true,
    })

    return { value: { isPlaced: true } }
  })

  on('ui.close', (_: any, e: any) => {
    h.closes.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)

    return { value: undefined }
  })

  on('ui.panes', () => ({ value: h.panes.slice() }))
  on('session.id', () => ({ value: h.sessionId }))
  on('session.info', () => ({
    value: {
      transcriptPath: '',
      ...(h.agentType === undefined ? {} : { agentType: h.agentType }),
    },
  }))

  // The engine's own end of the turn events: it echoes the turn's id, answers
  // a completed turn with its text. The
  // kit takes the object results of turn.start and turn.complete bare (a
  // { value } wrapper is refused as "returned no { turnId }" / "no { text }").
  on('turn.start', (_: any, e: any) => {
    h.turnStarts.push({ ...e })

    return { turnId: e.turnId }
  })
  on('turn.complete', (_: any, e: any) => {
    h.turnCompletes.push({ ...e })

    return { text: e.answer ?? '' }
  })

  // The engine's agent registry and its two events. `$.agent.list()` answers
  // what the test put in `h.agents`, or a deny while `h.agentListDeny` is set;
  // the results of agent.spawn and agent.report are bare, as the turn events'.
  on('agent.list', () =>
    h.agentListDeny ? { deny: h.agentListDeny } : { value: h.agents.slice() },
  )
  on('agent.spawn', (_: any, e: any) => {
    h.spawns.push({ ...e })
    const agentId = h.spawnIds.shift()
    if (agentId === undefined) return { deny: 'no' }

    return { model: 'test-model', agentId }
  })
  on('agent.report', (_: any, e: any) => {
    h.reports.push({ ...e })

    return { text: e.text }
  })

  h.lastStatus = () => h.statuses[h.statuses.length - 1]

  return h
}

function start($: any) {
  return $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
}

// A turn event as the engine raises it. The main loop carries no agentId.
function turnStart($: any, turnId: string, agentId?: string) {
  return $.turn.start({
    text: '',
    turnId,
    ...(agentId === undefined ? {} : { agentId }),
  })
}

function turnComplete($: any, turnId: string, agentId?: string) {
  return $.turn.complete({
    answer: 'done',
    durationMs: 1,
    isAborted: false,
    reason: 'answer',
    turnId,
    ...(agentId === undefined ? {} : { agentId }),
  })
}

// One entry of $.agent.list() as the engine lists a background subagent.
function agentInfo(id: string, status: string, parentId?: string) {
  return {
    id,
    description: `agent ${id}`,
    type: 'general-purpose',
    status,
    ...(parentId === undefined ? {} : { parentId }),
    kind: 'local_agent',
    taskStatus: status === 'running' ? 'running' : 'completed',
    label: `agent ${id}`,
    startTime: 0,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
  }
}

// An agent.spawn as the Agent tool raises it; `parentAgentId` is left out for
// the main loop's spawn.
function spawnAgent($: any, parentAgentId?: string) {
  return $.agent.spawn({
    prompt: 'do the work',
    ...(parentAgentId === undefined ? {} : { parentAgentId }),
  })
}

// An agent.report of a finished agent, for the main conversation unless
// `parentAgentId` says whose.
function reportAgent($: any, agentId: string, parentAgentId?: string) {
  return $.agent.report({
    agentId,
    ...(parentAgentId === undefined ? {} : { parentAgentId }),
    subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' },
    status: 'completed',
    text: 'done',
  })
}

function drawPane($: any, surface: (typeof SURFACES)[number]) {
  return $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'Pane',
    requestId: PANE_ID,
    props: PANE_PROPS,
  })
}

// All text under a drawn node, in document order.
function textOf(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(textOf).join('')
}

// The text of the row that carries `label`: the deepest drawn element showing
// the label, or its parent when the label stands alone in its own element and
// the parent holds no other row's label.
function rowText(tree: any, label: string): string {
  let hit: { node: any; parent: any } | undefined
  const walk = (node: any, parent: any) => {
    if (node === null || typeof node !== 'object') return
    if (textOf(node).includes(label)) hit = { node, parent }
    for (const kid of Array.isArray(node.children) ? node.children : []) {
      walk(kid, node)
    }
  }
  walk(tree, undefined)
  if (!hit) return ''

  const own = textOf(hit.node)
  const bare = own.trim().replace(/:$/, '').trim()
  if (bare !== label) return own

  const up = hit.parent ? textOf(hit.parent) : own
  const others = LABELS.filter(l => l !== label)

  return others.some(l => up.includes(l)) ? own : up
}

// Draws the pane on each surface and hands each drawn tree to `check`.
async function eachSurface($: any, check: (tree: any, surface: string) => void) {
  for (const surface of SURFACES) {
    const ui = await drawPane($, surface)
    const tree = await ui.drawn()
    await ui.unmount()
    check(tree, surface)
  }
}

// The Boss row must exist and read exactly `state` ("idle" or "working").
function expectBoss(tree: any, state: 'idle' | 'working') {
  const row = rowText(tree, 'Boss')
  expect(row).toContain('Boss')
  expect(row).toContain(state)
  expect(row).not.toContain(state === 'idle' ? 'working' : 'idle')
}

// Scenario: The Boss row reads "idle" at session start               (B-22)
test('B-22 The Boss row reads "idle" at session start', async ($, on) => {
  const h = harness($, on)
  // $.agent.list() lists no agent.
  expect(h.agents).toEqual([])
  await start($)
  await $.classic.SessionStart({
    source: 'startup',
    session_title: 'test',
    agent_type: 'boss',
  })

  await eachSurface($, tree => {
    expectBoss(tree, 'idle')
    // The Session name, if set, and Root agent rows are drawn as B-11 to B-16 say.
    const session = rowText(tree, 'Session name')
    expect(session).toContain('Session name')
    expect(session).toContain('test')
    const agent = rowText(tree, 'Root agent')
    expect(agent).toContain('Root agent')
    expect(agent).toContain('boss')
  })
})

// Scenario: A main-loop turn start sets the Boss row to "working"    (B-23)
test('B-23 A main-loop turn start sets the Boss row to "working"', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  const result = await turnStart($, 'turn-1')

  // The event resolves to the engine's { turnId } unchanged.
  expect(h.turnStarts).toHaveLength(1)
  expect(h.turnStarts[0].agentId).toBeUndefined()
  expect(result).toEqual({ turnId: 'turn-1' })
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })
})

// Scenario: A hot reload mid-turn resets the Boss row and it recovers (B-27)
test('B-27 A hot reload mid-turn resets the Boss row and it recovers', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({
    source: 'startup',
    session_title: 'test',
    agent_type: 'boss',
  })
  await turnStart($, 'turn-1')
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })

  // The module hot-reloads: session.start runs again, $.state is kept.
  await start($)

  expect(h.agents).toEqual([])
  await eachSurface($, tree => {
    expectBoss(tree, 'idle')
    // The identity rows are as before.
    expect(rowText(tree, 'Session name')).toContain('test')
    expect(rowText(tree, 'Root agent')).toContain('boss')
  })

  // The next main-loop turn start brings the row back to "working".
  await turnStart($, 'turn-2')

  expect(h.turnStarts).toHaveLength(2)
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })
})

// Scenario: Turn events never touch the status line                  (B-28)
test('B-28 Turn events never touch the status line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })
  const before = h.statuses.slice()
  expect(before.length).toBeGreaterThan(0)

  // Main-loop and subagent turns start and complete.
  await turnStart($, 'main-1')
  await turnStart($, 'sub-1', 'agent-1')
  await turnComplete($, 'sub-1', 'agent-1')
  await turnComplete($, 'main-1')
  await turnStart($, 'main-2')
  await turnComplete($, 'main-2')
  await turnStart($, 'sub-2', 'agent-2')
  await turnComplete($, 'sub-2', 'agent-2')

  // The events did reach the engine (the test fired what it says it fired).
  expect(h.turnStarts).toHaveLength(4)
  expect(h.turnStarts.filter((e: any) => e.agentId !== undefined)).toHaveLength(2)
  expect(h.turnCompletes).toHaveLength(4)
  // And none of them made a $.ui.status call.
  expect(h.statuses).toEqual(before)
})

// Scenario: A background agent keeps the Boss row "working" after the main
// turn ended                                                          (B-29)
test('B-29 A background agent keeps the Boss row "working" after the turn ended', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })
  h.spawnIds.push('bg-1')

  await turnStart($, 'turn-1')
  const spawned = await spawnAgent($)
  h.agents = [agentInfo('bg-1', 'running')]
  await turnComplete($, 'turn-1')

  // The spawn resolves to the engine's result unchanged.
  expect(h.spawns).toHaveLength(1)
  expect(h.spawns[0].parentAgentId).toBeUndefined()
  expect(spawned).toEqual({ model: 'test-model', agentId: 'bg-1' })
  expect(h.turnCompletes).toHaveLength(1)
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })
})

// Scenario: The Boss row returns to "idle" with the last background agent's
// report                                                              (B-31)
test('B-31 The Boss row returns to "idle" with the last background agent\'s report', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })
  h.spawnIds.push('bg-1', 'bg-2')

  await turnStart($, 'turn-1')
  await spawnAgent($)
  await spawnAgent($)
  h.agents = [agentInfo('bg-1', 'running'), agentInfo('bg-2', 'running')]
  await turnComplete($, 'turn-1')
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })

  // bg-1 reports; bg-2 still runs.
  h.agents = [agentInfo('bg-1', 'completed'), agentInfo('bg-2', 'running')]
  await reportAgent($, 'bg-1')
  expect(h.reports).toHaveLength(1)
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })

  // bg-2 reports; no agent runs.
  h.agents = [agentInfo('bg-1', 'completed'), agentInfo('bg-2', 'completed')]
  await reportAgent($, 'bg-2')
  expect(h.reports).toHaveLength(2)
  await eachSurface($, tree => {
    expectBoss(tree, 'idle')
  })
})

// Scenario: A failing agent listing does not stop session.start and keeps the
// Boss row as it was                                                  (B-35)
test('B-35 A failing agent listing does not stop session.start', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })
  h.spawnIds.push('bg-1')
  await turnStart($, 'turn-1')
  await spawnAgent($)
  h.agents = [agentInfo('bg-1', 'running')]
  await turnComplete($, 'turn-1')
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })
  const statusesBefore = h.statuses.length
  const registersBefore = h.registers.length

  h.agentListDeny = 'unavailable'
  await start($)

  // The status line is set again and the command registered again.
  expect(h.statuses.length).toBeGreaterThan(statusesBefore)
  expect(h.lastStatus()).toBe('agent (no agent) · session id 3f2c9a1b')
  expect(h.registers.length).toBeGreaterThan(registersBefore)
  // The Boss row still reads "working".
  await eachSurface($, tree => {
    expectBoss(tree, 'working')
  })
})

// Scenario: Agent events never touch the status line                 (B-37)
test('B-37 Agent events never touch the status line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup' })
  const before = h.statuses.slice()
  expect(before.length).toBeGreaterThan(0)
  h.spawnIds.push('bg-1', 'bg-2')

  await spawnAgent($)
  await spawnAgent($, 'bg-1')
  await reportAgent($, 'bg-1')
  await reportAgent($, 'bg-2', 'bg-1')

  // The events did reach the engine, with and without a parent.
  expect(h.spawns).toHaveLength(2)
  expect(h.spawns.map((e: any) => e.parentAgentId)).toEqual([undefined, 'bg-1'])
  expect(h.reports).toHaveLength(2)
  expect(h.reports.map((e: any) => e.parentAgentId)).toEqual([undefined, 'bg-1'])
  // And none of them made a $.ui.status call.
  expect(h.statuses).toEqual(before)
})
