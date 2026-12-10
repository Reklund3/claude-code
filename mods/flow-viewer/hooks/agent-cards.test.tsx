// Tests for the flow-viewer agent cards: the tree of cards that hangs under the
// Boss card (B-38, B-39 lives in register.test.tsx, B-40, B-43, B-47..B-50,
// B-52..B-54, B-57, B-58, B-60). Written before the implementation exists.
//
// The harness and helpers are copied from register.test.tsx and
// boss-params.test.tsx, with engine-side stubs for agent.list, agent.spawn and
// agent.report. A card, a branch, a gutter and the tree are found in the drawn
// tree by the `key` their Box carries: the kit's drawn elements expose it as
// `props.key`.
//
// A `Then` that finds nothing drawn (the mod draws no card yet) fails on a
// readable "<thing> drawn = false" line, which is EXPECTED-RED, never a crash.
import { expect, test } from 'claude-code/testing'

const PLUGIN = 'flow-viewer'
const COMMAND = 'agentflow-kenobi'
const PANE_ID = 'flow'
const PANE_TITLE = 'Pipeline flow'
const SESSION_ID = '3f2c9a1b-0000-4000-8000-000000000000'
const SHORT_ID = '3f2c9a1b'
const SURFACES = ['terminal', 'desktop'] as const

const PANE_PROPS = {
  title: PANE_TITLE,
  isFocused: false,
  bodyColumns: 40,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
} as const

// The hooks beneath the mod. `h` records what the mod called and holds what the
// test lets the engine answer (session id, root agent, the open panes, the
// agent listing, the id agent.spawn resolves).
function harness($: any, on: any) {
  const h: any = {
    opens: [] as any[],
    closes: [] as any[],
    statuses: [] as string[],
    registers: [] as any[],
    panes: [] as any[],
    sessionId: SESSION_ID,
    agentType: undefined as string | undefined,
    agents: [] as any[],
    agentListDeny: undefined as string | undefined,
    spawnAnswer: { model: 'test-model', agentId: 'bg-1' } as any,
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

  // agent.list answers with the { value } wrapper; agent.spawn and agent.report
  // answer with the event's own result.
  on('agent.list', () => (h.agentListDeny ? { deny: h.agentListDeny } : { value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))

  on('ui.panes', () => ({ value: h.panes.slice() }))
  on('session.id', () => ({ value: h.sessionId }))
  on('session.info', () => ({
    value: {
      transcriptPath: '',
      ...(h.agentType === undefined ? {} : { agentType: h.agentType }),
    },
  }))

  // The person runs the command.
  h.run = () =>
    $.command.run({
      command: COMMAND,
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 120 },
    })
  h.lastStatus = () => h.statuses[h.statuses.length - 1]

  return h
}

function start($: any) {
  return $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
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

// Draws the pane on each surface and hands each drawn tree to `check`.
async function eachSurface($: any, check: (tree: any, surface: string) => void) {
  for (const surface of SURFACES) {
    const ui = await drawPane($, surface)
    const tree = await ui.drawn()
    await ui.unmount()
    check(tree, surface)
  }
}

// ---- Reading the drawn tree ----

// All text under a drawn node, in document order.
function textOf(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(textOf).join('')
}

// The element children of a drawn node (strings and nulls left out).
function elems(node: any): any[] {
  const kids = node && Array.isArray(node.children) ? node.children : []

  return kids.filter((k: any) => k !== null && typeof k === 'object')
}

// The first node, in document order, whose props carry `key`.
function findKey(node: any, key: string): any {
  if (node === null || typeof node !== 'object') return undefined
  if (node.props?.key === key) return node
  for (const kid of elems(node)) {
    const hit = findKey(kid, key)
    if (hit) return hit
  }

  return undefined
}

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

// "card line X": "│ " + X padded with spaces to (card width - 4) + " │".
const cardLine = (x: string, width: number) => `│ ${x.padEnd(width - 4)} │`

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

const LINES_3 = (n: number) => Array.from({ length: n }, () => '   ')
const BAR_3 = (n: number) => Array.from({ length: n }, () => '│  ')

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
    expect(branchKids[0]?.props).toMatchObject({ key: 'gutter-a-1', mono: true, width: 3 })
    expect(branchKids[1]?.props).toMatchObject({ flexDirection: 'column' })
    expect(keysOf(branchKids[1])[0]).toBe('card-a-1')

    expect(cardOf(tree, 'a-1').props.mono).toBe(true)
    expect(cardLines(tree, 'a-1')).toEqual([
      `╭${'─'.repeat(12)} architect ${'─'.repeat(12)}╮`,
      cardLine('architect · running', 37),
      cardLine('Design cards', 37),
      cardLine('▶ Plan the cards', 37),
      `╰${'─'.repeat(35)}╯`,
    ])
    expect(gutterLines(tree, 'a-1')).toEqual(['│  ', '└▶ ', '   ', '   ', '   '])

    // The Root agent row and the Boss card come before the tree, outside it.
    const rootKeys = keysOf(tree)
    expect(rootKeys.indexOf('root-agent')).toBeGreaterThanOrEqual(0)
    expect(rootKeys.indexOf('tree')).toBeGreaterThan(rootKeys.indexOf('root-agent'))
    expect(textOf(elems(tree)[0])).toContain('Root agent')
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
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│  ', '├▶ ', '│  ', '│  ', '│  '].join('|')}`)
    expect(`${at} ${gutterLines(tree, 'a-2').join('|')}`).toBe(`${at} ${['│  ', '└▶ ', '   ', '   ', '   '].join('|')}`)
  })

  await spawn($, h, 'c-1', { prompt: 'fix', parentAgentId: 'a-1' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│  ', '├▶ ', ...BAR_3(8)].join('|')}`)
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
    expect(`(${surface}) ${cardLines(tree, 'a-1')[3]}`).toBe(`(${surface}) ${cardLine('◀ (no text)', 37)}`)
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
    expect(`(${surface}) ${cardLines(tree, 'a-1')[1]}`).toBe(`(${surface}) ${cardLine('architect · completed', 37)}`)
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
    expect(`(${surface}) ${cardLines(tree, 'a-1')[1]}`).toBe(`(${surface}) ${cardLine('architect · running', 37)}`)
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

// Scenario: The overflow count grows, uses the plural and survives a hot reload
//                                                                        (B-52)
test('B-52 The overflow count grows, uses the plural and survives a hot reload', async ($, on) => {
  const h = harness($, on)
  await start($)
  for (let n = 1; n <= 12; n++) {
    await spawn($, h, `a-${n}`, { prompt: 'go' })
    await report($, `a-${n}`, 'completed', 'done')
  }
  await spawn($, h, 'a-13', { prompt: 'go' })
  await spawn($, h, 'a-14', { prompt: 'go' })

  const overflow = '… 2 finished agents not shown'
  const expectedBranches = Array.from({ length: 12 }, (_, i) => `branch-a-${i + 3}`)
  await eachSurface($, (tree, surface) => {
    const kids = elems(treeOf(tree))
    expect(`(${surface}) ${keysOf(treeOf(tree)).slice(0, 12).join(',')}`).toBe(`(${surface}) ${expectedBranches.join(',')}`)
    expect(`(${surface}) ${kids.length} children, last: ${textOf(kids[kids.length - 1])}`).toBe(`(${surface}) 13 children, last: ${overflow}`)
    expect(kids[kids.length - 1]?.type).toBe('Text')
  })

  // The module hot-reloads: session.start runs again, $.agent.list() lists none.
  h.agents = []
  await start($)

  await eachSurface($, (tree, surface) => {
    const kids = elems(treeOf(tree))
    expect(`(${surface}) last child: ${textOf(kids[kids.length - 1])}`).toBe(`(${surface}) last child: ${overflow}`)
    expect(kids[kids.length - 1]?.type).toBe('Text')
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

    // The Session name row, the Root agent row and the Boss card come before
    // the tree in the root column, outside it.
    const kids = elems(tree)
    expect(`${at} root keys: ${keysOf(tree).join(',')}`).toBe(`${at} root keys: ,,root-agent,tree`)
    expect(textOf(kids[0])).toContain('Session name')
    expect(textOf(kids[1])).toContain('Root agent')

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
    expect(`(${surface}) ${cardLines(tree, 'a-1')[1]}`).toBe(`(${surface}) ${cardLine('architect · waiting', 37)}`)
  })

  await report($, 'a-1', 'completed', 'done')
  h.agents = [agentInfo('a-1', { type: 'architect', status: 'running' })]
  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${cardLines(tree, 'a-1')[1]}`).toBe(`(${surface}) ${cardLine('architect · completed', 37)}`)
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
    expect(`${at} widths ${[topWidth(tree, 'a-1'), topWidth(tree, 'c-1'), topWidth(tree, 'g-1')].join(',')}`).toBe(`${at} widths 37,34,31`)
    expect(`${at} ${gutterLines(tree, 'a-1').join('|')}`).toBe(`${at} ${['│  ', '└▶ ', ...LINES_3(13)].join('|')}`)
  })
})
