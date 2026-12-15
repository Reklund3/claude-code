// Tests for the flow-viewer agent cards: the tree of cards that hangs under the
// Boss card (B-38, B-39 lives in register.test.tsx, B-40, B-43, B-47..B-50,
// B-52..B-54, B-57, B-58, B-60), and the scenarios for concurrent spawns, the
// turn-end check, idle children, agent colors and write failures (F1, F3, F10,
// F4, T8). Written before the implementation exists.
//
// The harness and helpers come from hooks/harness.ts, with this file's own
// engine-side stubs for agent.list, agent.spawn and agent.report. A card, a branch, a gutter and the tree are found in the drawn
// tree by the `key` their Box carries: the kit's drawn elements expose it as
// `props.key`.
//
// A `Then` that finds nothing drawn (the mod draws no card yet) fails on a
// readable "<thing> drawn = false" line, which is EXPECTED-RED, never a crash.
import { expect, mock, test } from 'claude-code/testing'
import { PANE_ID, SESSION_ID, SHORT_ID, baseHarness, start, drawPane, eachSurface, textOf, elems, findKey, cardLine } from './harness'
import { LANE } from '../hooks/packetRoutes'

const ENGINE_TEXT = 'engine answer'
const MAIN_TURN = 'main-turn'

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h` records what the mod called and holds what the test lets the
// engine answer (session id, root agent, the open panes, the agent listing, the
// id agent.spawn resolves).
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.agentListDeny = undefined as string | undefined
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  // agent.spawn answers agentId = the call's description when true.
  h.spawnById = false
  // ui.status is refused when set.
  h.statusDeny = undefined as string | undefined
  // The agent files the engine can read, keyed by path suffix; a path no suffix
  // matches is refused. Every fs.read path is recorded in `reads`.
  h.files = {} as Record<string, string>
  h.reads = [] as string[]
  h.env = { HOME: '/home/u' } as Record<string, string | undefined>
  h.root = '/repo'
  h.cwd = '/repo'
  // Every write to the mod's agentNodes is refused when set; the refused keys
  // are recorded.
  h.stateDeny = false
  h.stateDenied = [] as string[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return h.statusDeny ? { deny: h.statusDeny } : { value: undefined }
  })

  // agent.list answers with the { value } wrapper; agent.spawn and agent.report
  // answer with the event's own result.
  on('agent.list', () => (h.agentListDeny ? { deny: h.agentListDeny } : { value: h.agents.slice() }))
  on('agent.spawn', (_: any, e: any) => (h.spawnById ? { model: 'test-model', agentId: e.description } : h.spawnAnswer))
  on('agent.report', (_: any, e: any) => ({ text: e.text }))

  // The engine's answers to the turn events: bare results, no { value } wrapper.
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: ENGINE_TEXT }))

  // The directories the mod looks for agent files in, and the files in them.
  on('session.root', () => ({ value: h.root }))
  on('session.cwd', () => ({ value: h.cwd }))
  on('env.get', (_: any, e: any) => ({ value: h.env[e.name] }))
  on('fs.read', (_: any, e: any) => {
    h.reads.push(e.path)
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })

  // state.set is raised for the mod's own writes; a write the test refuses
  // answers { deny } in the host's place.
  on('state.set', (_: any, e: any, next: any) => {
    if (h.stateDeny && e.key === 'agentNodes') {
      h.stateDenied.push(e.key)

      return { deny: 'refused' }
    }

    return next(e)
  })

  return h
}

// ---- Reading the drawn tree ----

// Every node, depth first.
function everyNode(node: any, out: any[] = []): any[] {
  if (node === null || typeof node !== 'object') return out
  out.push(node)
  for (const kid of elems(node)) everyNode(kid, out)

  return out
}

const keysOf = (node: any): (string | undefined)[] => elems(node).map(k => k.props?.key)

// A found node, or a readable failure naming what was not drawn.
function must(node: any, what: string): any {
  expect(`${what} drawn = ${node !== undefined}`).toBe(`${what} drawn = true`)

  return node
}

const treeOf = (tree: any) => must(findKey(tree, 'tree'), 'the Box keyed "tree"')
const branchOf = (tree: any, id: string) => must(findKey(tree, `branch-${id}`), `the Box keyed "branch-${id}"`)
const cardOf = (tree: any, id: string) => must(findKey(tree, `card-${id}`), `the Box keyed "card-${id}"`)
const gutterOf = (tree: any, id: string) => must(findKey(tree, `gutter-${id}`), `the Box keyed "gutter-${id}"`)

// The column Box of a branch: the second child, after the gutter.
const columnOf = (tree: any, id: string) => elems(branchOf(tree, id))[1]
const cardLines = (tree: any, id: string): string[] => textOf(cardOf(tree, id)).split('\n')
const gutterLines = (tree: any, id: string): string[] => textOf(gutterOf(tree, id)).split('\n')
const topWidth = (tree: any, id: string): number => (cardLines(tree, id)[0] ?? '').length

// The bottom border of a card `width` columns wide: `╰─ L ─…─╯` for a left group
// alone, `╰─ L ─…─ R ─╯` with a right group; at least one dash lies between the
// groups. A card with no known model shows no right group in these tests.
const bottomBorder = (width: number, left: string, right?: string) =>
  right === undefined
    ? `╰─ ${left} ${'─'.repeat(width - left.length - 5)}╯`
    : `╰─ ${left} ${'─'.repeat(width - left.length - right.length - 8)} ${right} ─╯`

// The pane is drawn 40 columns wide; a top-level card is that minus the gutter lane.
const CARD_WIDTH = 40 - LANE

// The card's bottom border (row 4: top border, description, two message rows).
const expectBottom = (surface: string, tree: any, id: string, left: string, width = CARD_WIDTH) =>
  expect(`(${surface}) ${id} bottom: ${cardLines(tree, id)[4]}`).toBe(`(${surface}) ${id} bottom: ${bottomBorder(width, left)}`)

// ---- Driving the engine ----

// An agent.spawn answered with `agentId`. `args` carries parentAgentId,
// subagentType, description, prompt.
function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', ...args })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string, parentAgentId?: string) {
  return $.agent.report({
    agentId,
    ...(parentAgentId === undefined ? {} : { parentAgentId }),
    subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' },
    status,
    text,
  })
}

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

// The desktop's drawn tree leaves `overflowY` out (the prop is "terminal only for
// now"; other surfaces scroll the whole tree), so the scroll Box is told by its
// prop on the terminal alone and by its key "tree" on both.
const SCROLLS_HERE = (surface: string) => surface === 'terminal'

const LINES_2 = (n: number) => Array.from({ length: n }, () => '  ')
const BAR_2 = (n: number) => Array.from({ length: n }, () => '│ ')

// Scenario: A spawned agent gets a card under the Boss card              (B-38)
test('B-38 A spawned agent gets a card under the Boss card', async ($, on) => {
  const h = harness($, on)
  await start($)

  const result = await spawn($, h, 'a-1', {
    subagentType: 'architect',
    description: 'Design cards',
    prompt: 'Plan the cards\nrest',
  })

  expect(result).toEqual({ model: 'test-model', agentId: 'a-1' })
  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const treeBox = treeOf(tree)
    if (SCROLLS_HERE(surface)) expect(`${at} tree overflowY = ${treeBox.props?.overflowY}`).toBe(`${at} tree overflowY = scroll`)
    expect(keysOf(treeBox)).toEqual(['branch-a-1'])

    const branchKids = elems(branchOf(tree, 'a-1'))
    expect(branchKids[0]?.props).toMatchObject({ key: 'gutter-a-1', mono: true, width: LANE })
    expect(keysOf(branchKids[1])[0]).toBe('card-a-1')

    expect(cardOf(tree, 'a-1').props.mono).toBe(true)
    expect(cardLines(tree, 'a-1')).toEqual([
      `╭${'─'.repeat(12)} architect ${'─'.repeat(13)}╮`,
      cardLine('Design cards', CARD_WIDTH),
      cardLine('▶ Plan the cards', CARD_WIDTH),
      cardLine('', CARD_WIDTH),
      bottomBorder(CARD_WIDTH, 'architect · running'),
    ])
    expect(gutterLines(tree, 'a-1')).toEqual(['│ ', '└▶', '  ', '  ', '  '])

    // The Boss card comes first, before the tree, outside it; there is no Root agent row.
    const rootKeys = keysOf(tree)
    expect(rootKeys.indexOf('root-agent')).toBeGreaterThanOrEqual(0)
    expect(rootKeys.indexOf('tree')).toBeGreaterThan(rootKeys.indexOf('root-agent'))
    expect(rootKeys[0]).toBe('root-agent')
    expect(textOf(tree)).not.toContain('Root agent')
    expect(findKey(treeBox, 'root-agent')).toBeUndefined()
  })
})

// Scenario: Siblings share one line, and the last one closes it          (B-40)
test('B-40 Siblings share one line, and the last one closes it', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'a-1', { prompt: 'go' })
  await spawn($, h, 'a-2', { prompt: 'go' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│ ', '├▶', '│ ', '│ ', '│ '].join('|')}`)
    expect(`${at} ${gutterLines(tree, 'a-2').join('|')}`).toBe(`${at} ${['│ ', '└▶', '  ', '  ', '  '].join('|')}`)
  })

  await spawn($, h, 'c-1', { prompt: 'fix', parentAgentId: 'a-1' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│ ', '├▶', ...BAR_2(8)].join('|')}`)
    expect(keysOf(columnOf(tree, 'a-1'))).toEqual(['card-a-1', 'branch-c-1'])
    expect(keysOf(treeOf(tree))).toEqual(['branch-a-1', 'branch-a-2'])
  })
})

// Scenario: An empty report text has a fallback                          (B-43)
test('B-43 An empty report text has a fallback', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { prompt: 'go' })

  await report($, 'a-1', 'stopped', '')

  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${cardLines(tree, 'a-1')[2]}`).toBe(`(${surface}) ${cardLine('◀ (no text)', CARD_WIDTH)}`)
  })
})

// Scenario: A finished card survives a reload that no longer lists it    (B-47)
test('B-47 A finished card survives a reload that no longer lists it', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })
  await report($, 'a-1', 'completed', 'done')

  // The module hot-reloads: session.start runs again, $.agent.list() lists none.
  h.agents = []
  await start($)

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · completed')
  })
})

// Scenario: No session id appears on any card                            (B-48)
test('B-48 No session id appears on any card', async ($, on) => {
  const h = harness($, on)
  h.sessionId = SESSION_ID
  await start($)
  await spawn($, h, 'a-1', { prompt: 'go' })
  await spawn($, h, 'c-1', { prompt: 'go', parentAgentId: 'a-1' })
  await report($, 'c-1', 'completed', 'ok', 'a-1')

  await eachSurface($, (tree, surface) => {
    const treeBox = treeOf(tree)
    // The cards are drawn, so the absence below is not an empty tree's.
    cardOf(tree, 'a-1')
    cardOf(tree, 'c-1')
    expect(`(${surface}) tree text holds the id = ${textOf(treeBox).includes(SESSION_ID)}`).toBe(`(${surface}) tree text holds the id = false`)
    expect(`(${surface}) tree text holds the short id = ${textOf(treeBox).includes(SHORT_ID)}`).toBe(`(${surface}) tree text holds the short id = false`)
  })
})

// Scenario: A failing $.agent.list() leaves the cards as they were       (B-49)
test('B-49 A failing agent listing leaves the cards as they were', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })
  const statusesBefore = h.statuses.length
  const registersBefore = h.registers.length

  // The listing rejects at the reload and while the pane is drawn.
  h.agentListDeny = 'unavailable'
  await start($)

  // session.start completes as B-35 says: status line set, command registered.
  expect(h.statuses.length).toBeGreaterThan(statusesBefore)
  expect(h.registers.length).toBeGreaterThan(registersBefore)
  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · running')
  })
})

// Scenario: An unknown parent draws the card at the top level            (B-50)
test('B-50 An unknown parent draws the card at the top level', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'c-1', { prompt: 'go', parentAgentId: 'x-9' })

  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${keysOf(treeOf(tree)).join(',')}`).toBe(`(${surface}) branch-c-1`)
  })
})

// Scenario: The card region is the pane's one scroll region              (B-53)
test('B-53 The card region is the pane\'s one scroll region', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', session_title: 'test' })
  await spawn($, h, 'a-1', { prompt: 'go' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    if (SCROLLS_HERE(surface)) {
      const scrolling = everyNode(tree).filter(n => n.type === 'Box' && n.props?.overflowY === 'scroll')
      expect(`${at} scroll Boxes: ${scrolling.map(n => n.props.key).join(',')}`).toBe(`${at} scroll Boxes: tree`)
    }

    // The Session name row and the Boss card come before the tree in the root
    // column, outside it; there is no Root agent row.
    const kids = elems(tree)
    expect(`${at} root keys: ${keysOf(tree).join(',')}`).toBe(`${at} root keys: ,root-agent,tree`)
    expect(textOf(kids[0])).toContain('Session name')
    expect(kids[1].props?.key).toBe('root-agent')
    expect(textOf(tree)).not.toContain('Root agent')

    const withHeight = everyNode(tree).filter(n => n.props && 'height' in n.props)
    expect(`${at} Boxes setting height: ${withHeight.length}`).toBe(`${at} Boxes setting height: 0`)
  })
})

test('B-53 The tree Box is still drawn, and empty, when no agent was ever spawned', async ($, on) => {
  harness($, on)
  await start($)

  await eachSurface($, (tree, surface) => {
    const treeBox = treeOf(tree)
    if (SCROLLS_HERE(surface)) expect(`(${surface}) tree overflowY = ${treeBox.props?.overflowY}`).toBe(`(${surface}) tree overflowY = scroll`)
    expect(`(${surface}) tree children = ${elems(treeBox).length}`).toBe(`(${surface}) tree children = 0`)
    expect(`(${surface}) tree text = "${textOf(treeBox)}"`).toBe(`(${surface}) tree text = ""`)
  })
})

// Scenario: The width request follows the pane_columns setting           (B-54)
test('B-54 The width request follows the pane_columns setting', { options: { pane_columns: 120 } }, async ($, on) => {
  const h = harness($, on)
  await start($)

  await h.run()

  expect(h.opens).toHaveLength(1)
  expect(h.opens[0]).toMatchObject({ id: PANE_ID, columns: 120, closeOnEscape: true })
})

// Scenario: A report for an unknown agent makes no card                  (B-57)
test('B-57 A report for an unknown agent makes no card', async ($, on) => {
  harness($, on)
  await start($)

  const result = await report($, 'z-1', 'completed', 'hi')

  expect(result).toEqual({ text: 'hi' })
  await eachSurface($, (tree, surface) => {
    const treeBox = treeOf(tree)
    expect(`(${surface}) z-1 branch drawn = ${findKey(treeBox, 'branch-z-1') !== undefined}`).toBe(`(${surface}) z-1 branch drawn = false`)
  })
})

// Scenario: The live listing sets the shown status until a report arrives
//                                                                        (B-58)
test('B-58 The live listing sets the shown status until a report arrives', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  h.agents = [agentInfo('a-1', { type: 'architect', status: 'waiting', taskStatus: 'completed' })]
  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · waiting')
  })

  await report($, 'a-1', 'completed', 'done')
  h.agents = [agentInfo('a-1', { type: 'architect', status: 'running' })]
  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · completed')
  })
})

// Scenario: Nesting continues past one level                             (B-60)
test('B-60 Nesting continues past one level', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'a-1', { prompt: 'go' })
  await spawn($, h, 'c-1', { prompt: 'go', parentAgentId: 'a-1' })
  await spawn($, h, 'g-1', { prompt: 'go', parentAgentId: 'c-1' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expect(keysOf(columnOf(tree, 'a-1'))).toEqual(['card-a-1', 'branch-c-1'])
    expect(keysOf(columnOf(tree, 'c-1'))).toEqual(['card-c-1', 'branch-g-1'])
    expect(`${at} widths ${[topWidth(tree, 'a-1'), topWidth(tree, 'c-1'), topWidth(tree, 'g-1')].join(',')}`).toBe(`${at} widths 38,36,34`)
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│ ', '└▶', ...LINES_2(13)].join('|')}`)
  })
})

// ---- Turn events and the agent files ----

const mainEnd = ($: any) =>
  $.turn.complete({
    answer: 'a',
    durationMs: 5,
    isAborted: false,
    turnId: MAIN_TURN,
    reason: 'answer',
  })

// The agent file an agent type reads its name and color from.
const AGENT_FILE_AT = '/repo/.claude/agents'
const agentFile = (name: string, color: string) => `---\nname: ${name}\ncolor: ${color}\n---\nYou are ${name}.\n`

// The `color` of every drawn piece under a node: a card's border segments.
const colorsIn = (node: any): any[] => everyNode(node).map(n => n.props?.color).filter(c => c !== undefined)

// Reads what a card shows on one of its rows (0 = top border, 1 = description,
// 2 and 3 = the message, 4 = bottom border).
function expectRow($: any, tree: any, surface: string, id: string, row: number, text: string) {
  expect(`(${surface}) ${id} row ${row}: ${cardLines(tree, id)[row]}`).toBe(`(${surface}) ${id} row ${row}: ${cardLine(text, CARD_WIDTH)}`)
}

// Scenario: Agents spawned at the same time each get a card              (F1)
// Eight spawns run through Promise.all. If the kit runs hooks one at a time this
// passes on today's code and is a regression guard.
test('Agents spawned at the same time each get a card', async ($, on) => {
  const h = harness($, on)
  h.spawnById = true
  await start($)
  const ids = Array.from({ length: 8 }, (_, i) => `a-${i + 1}`)

  const results = await Promise.all(ids.map(id => $.agent.spawn({ prompt: 'go', description: id, subagentType: 'architect' } as any)))

  expect(results.map((r: any) => r.agentId)).toEqual(ids)
  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${[...keysOf(treeOf(tree))].sort().join(',')}`).toBe(`(${surface}) ${ids.map(id => `branch-${id}`).sort().join(',')}`)
  })

  for (const id of ids) await report($, id, 'completed', `done ${id}`)

  await eachSurface($, (tree, surface) => {
    for (const id of ids) expectBottom(surface, tree, id, 'architect · completed')
  })
})

// Scenario: An agent the listing showed as killed stays stopped          (F3)
test('An agent the listing showed as killed stays stopped', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  h.agents = [agentInfo('a-1', { type: 'architect', status: 'killed' })]
  await mainEnd($)
  h.agents = []

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · stopped')
  })
})

// Scenario: An agent missing from the listing at a main turn end is stopped (F3)
test('An agent missing from the listing at a main turn end is stopped', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  h.agents = []
  await mainEnd($)

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · stopped')
    expectRow($, tree, surface, 'a-1', 2, '▶ go')
  })
})

// Scenario: A failed listing at a main turn end changes no card          (F3)
// A regression guard: the code already leaves the card running.
test('A failed listing at a main turn end changes no card', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  h.agentListDeny = 'unavailable'
  await mainEnd($)

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · running')
  })
})

// Scenario: A report after the turn-end check still sets the status and the
// report line                                                            (F3)
test('A report after the turn-end check still sets the status and the report line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })
  h.agents = []
  await mainEnd($)
  // Given "a-1" was marked stopped at the main turn end.
  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · stopped')
  })

  await report($, 'a-1', 'completed', 'done')

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · completed')
    expectRow($, tree, surface, 'a-1', 2, '◀ done')
  })
})

// Scenario: An idle child reads idle                                     (F10)
test('An idle child reads idle', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'bg-1', { subagentType: 'general-purpose', prompt: 'go' })

  // The main turn completed while bg-1 ran.
  h.agents = [agentInfo('bg-1', { status: 'running' })]
  await mainEnd($)
  h.agents = [agentInfo('bg-1', { status: 'idle' })]

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'bg-1', 'general-purpose · idle')
  })
})

// Scenario: An idle child after a reload reads idle                      (F10)
test('An idle child after a reload reads idle', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  h.agents = [agentInfo('a-1', { type: 'architect', status: 'idle' })]
  await start($)

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'a-1', 'architect · idle')
  })
})

// Scenario: A dropped card whose agent is listed idle again is drawn after a hot
// reload                                                                 (B-255)
test('B-255 row 1: A dropped card whose agent is listed idle again is drawn after a hot reload', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await spawn($, h, 'bg-1', { subagentType: 'general-purpose', prompt: 'go' })

  // The main turn ends with a listing that leaves bg-1 out: it is stopped.
  h.agents = []
  await mainEnd($)
  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'bg-1', 'general-purpose · stopped')
  })

  // The finished lifetime (10 s) passes: the card expires and bg-1 is dropped.
  await clock.advance(10_000)
  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) card-bg-1 drawn = ${findKey(tree, 'card-bg-1') !== undefined}`).toBe(`(${surface}) card-bg-1 drawn = false`)
  })

  // A hot reload: the listing names bg-1 idle.
  h.agents = [agentInfo('bg-1', { status: 'idle' })]
  await start($)

  await eachSurface($, (tree, surface) => {
    expectBottom(surface, tree, 'bg-1', 'general-purpose · idle')
  })
})

// Scenario Outline: A card's border uses the agent's own color          (F4)
// Regression guards: the code already reads the color from the agent file.
const BORDER_COLORS = [
  { color: 'blue', key: 'blue_FOR_SUBAGENTS_ONLY' },
  { color: 'cyan', key: 'cyan_FOR_SUBAGENTS_ONLY' },
  { color: 'magenta', key: 'subtle' },
] as const

for (const row of BORDER_COLORS) {
  test(`A card's border uses the agent's own color [${row.color} -> ${row.key}]`, async ($, on) => {
    const h = harness($, on)
    h.files[`${AGENT_FILE_AT}/architect.md`] = agentFile('architect', row.color)
    await start($)

    await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

    await eachSurface($, (tree, surface) => {
      const colors = colorsIn(cardOf(tree, 'a-1'))
      expect(`(${surface}) border colors = ${colors.length > 0 ? [...new Set(colors)].join(',') : '<none>'}`).toBe(`(${surface}) border colors = ${row.key}`)
    })
  })
}

// Scenario: An agent file whose name does not match gets the default color (F4)
test('An agent file whose name does not match gets the default color', async ($, on) => {
  const h = harness($, on)
  h.files[`${AGENT_FILE_AT}/architect.md`] = agentFile('coder', 'blue')
  await start($)

  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  await eachSurface($, (tree, surface) => {
    const colors = colorsIn(cardOf(tree, 'a-1'))
    expect(`(${surface}) border colors = ${colors.length > 0 ? [...new Set(colors)].join(',') : '<none>'}`).toBe(`(${surface}) border colors = subtle`)
  })
})

// Scenario: The Boss card uses the root agent's color                    (F4)
test('The Boss card uses the root agent\'s color', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  h.files[`${AGENT_FILE_AT}/boss.md`] = agentFile('boss', 'purple')
  await start($)

  await eachSurface($, (tree, surface) => {
    const colors = colorsIn(must(findKey(tree, 'root-agent'), 'the Box keyed "root-agent"'))
    expect(`(${surface}) Boss border colors = ${colors.length > 0 ? [...new Set(colors)].join(',') : '<none>'}`).toBe(`(${surface}) Boss border colors = purple_FOR_SUBAGENTS_ONLY`)
  })
})

// Scenario: Agent files are read once per type                           (F4)
test('Agent files are read once per type', async ($, on) => {
  const h = harness($, on)
  h.files[`${AGENT_FILE_AT}/architect.md`] = agentFile('architect', 'blue')
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })
  await spawn($, h, 'a-2', { subagentType: 'architect', prompt: 'go' })

  for (let draw = 0; draw < 3; draw++) {
    const ui = await drawPane($, 'terminal')
    await ui.drawn()
    await ui.unmount()
  }

  const counts = new Map<string, number>()
  for (const path of h.reads.filter((p: string) => p.endsWith('/architect.md'))) counts.set(path, (counts.get(path) ?? 0) + 1)
  expect(counts.size).toBeGreaterThan(0)
  const over = [...counts].filter(([, n]) => n > 1).map(([path, n]) => `${path} x${n}`)
  expect(`architect.md read more than once: ${over.length > 0 ? over.join(', ') : 'none'}`).toBe('architect.md read more than once: none')
})

// Scenario: A spawn's result passes through when the mod's state write fails (T8)
// A regression guard.
test('A spawn\'s result passes through when the mod\'s state write fails', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.stateDeny = true

  const result = await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })

  expect(result).toEqual({ model: 'test-model', agentId: 'a-1' })
  expect(`agentNodes writes refused = ${h.stateDenied.length > 0}`).toBe('agentNodes writes refused = true')
})
