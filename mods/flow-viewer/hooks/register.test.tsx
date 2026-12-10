// Tests for the flow-viewer mod, phase one: a command toggles a pane that shows
// the session name and the root agent, and a status line is always set.
//
// Written before the mod exists. `claude plugin test <folder>` loads the plugin
// under test from its manifest (hooks/register.tsx through hooks/hooks.json),
// so this file imports nothing of the mod. Each test hands the engine its own
// `$` and an `on` whose hooks stand beneath the mod: they stand for the engine
// and answer the calls the mod makes (`$.ui.open`, `$.ui.panes`, ...).
//
// Overrides of the contract in force here: the command is `agentflow-kenobi`
// (the contract's "/flow"); the pane id and requestId stay `flow`; the title is
// 'Pipeline flow'; the open call carries `closeOnEscape: true`; the status line
// is set in session.start and in every classic.SessionStart; the mod stores
// nothing in $.store and keeps no stored toggle flag.
//
// Doubles used by every test (see `harness`):
//   - a person closing the pane (Ctrl+X then X) cannot be pressed in the kit, so
//     it is a `$.ui.panes()` that no longer lists the pane;
//   - a hot reload is a second `$.session.start` with `$.state` kept;
//   - /clear and /resume are a `$.classic.SessionStart({ source })`.
import { expect, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

const PLUGIN = 'flow-viewer'
const COMMAND = 'agentflow-kenobi'
const PANE_ID = 'flow'
const PANE_TITLE = 'Pipeline flow'
const SESSION_ID = '3f2c9a1b-0000-4000-8000-000000000000'
const SHORT_ID = '3f2c9a1b'
const SURFACES = ['terminal', 'desktop'] as const
const LABELS = ['Session name', 'Root agent']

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
    order: [] as string[],
    statusesAtRegister: undefined as string[] | undefined,
    panes: [] as any[],
    agents: [] as AgentInfo[],
    sessionId: SESSION_ID,
    agentType: undefined as string | undefined,
    registerDeny: false,
  }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}))

  on('command.register', (_: any, e: any) => {
    h.order.push('command.register')
    h.registers.push({ ...e })
    h.statusesAtRegister = h.statuses.slice()
    if (h.registerDeny) return { deny: `the name "${e.name}" is taken` }

    return { value: { command: e.name } }
  })

  on('ui.status', (_: any, e: any) => {
    h.order.push('ui.status')
    h.statuses.push(e.text)

    return { value: undefined }
  })

  on('ui.open', (_: any, e: any) => {
    h.order.push('ui.open')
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
    h.order.push('ui.close')
    h.closes.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)

    return { value: undefined }
  })

  on('ui.panes', () => ({ value: h.panes.slice() }))
  on('agent.list', () => ({ value: h.agents.slice() }))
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
  // The person closes the pane with Ctrl+X then X: the engine no longer lists it.
  h.personCloses = () => {
    h.panes = h.panes.filter((p: any) => p.id !== PANE_ID)
  }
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

// Scenario: No pane exists when a process starts                     (B-01)
test('No pane exists when a process starts', async ($, on) => {
  const h = harness($, on)

  await start($)

  // The kit's `$` carries no `ui.panes` (the engine never raises it), so the
  // stub the harness answers the mod's `$.ui.panes()` with is read directly:
  // it lists a pane only if the mod opened one.
  expect(h.panes.filter((p: any) => p.id === PANE_ID)).toHaveLength(0)
  expect(h.opens).toHaveLength(0)
  // The engine call itself: session.start made no ui.open and no ui.close.
  expect(h.order).not.toContain('ui.open')
  expect(h.order).not.toContain('ui.close')
})

// Scenario: Only the /agentflow-kenobi command opens the pane        (B-02)
test('Only the /agentflow-kenobi command opens the pane', async ($, on) => {
  const h = harness($, on)

  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  expect(h.opens).toHaveLength(0)
})

// Scenario: /agentflow-kenobi is registered at session start         (B-03)
test('/agentflow-kenobi is registered at session start', async ($, on) => {
  const h = harness($, on)

  await start($)

  expect(h.registers).toHaveLength(1)
  expect(h.registers[0]).toMatchObject({
    name: COMMAND,
    description: 'Toggle the Pipeline flow pane',
  })
  // register is the last thing session.start does, after the status line.
  expect(h.order[h.order.length - 1]).toBe('command.register')
})

// Scenario: A taken command name does not stop the status line       (B-04)
test('A taken command name does not stop the status line', async ($, on) => {
  const h = harness($, on)
  h.registerDeny = true

  // The refused registration may throw out of session.start or be caught by
  // the mod; either way the contract asks only that the status line was set.
  await start($).catch(() => undefined)

  const text = `agent (no agent) · session id ${SHORT_ID}`
  expect(h.registers).toHaveLength(1)
  expect(h.statusesAtRegister).toContain(text)
  expect(h.statuses).toContain(text)
})

// Scenario: /agentflow-kenobi opens the pane when it is not open     (B-05)
test('/agentflow-kenobi opens the pane when it is not open', async ($, on) => {
  const h = harness($, on)
  await start($)
  expect(h.panes.filter((p: any) => p.id === PANE_ID)).toHaveLength(0)

  const result = await h.run()

  expect(h.opens).toHaveLength(1)
  expect(h.opens[0]).toMatchObject({
    id: PANE_ID,
    title: PANE_TITLE,
    closeOnEscape: true,
  })
  expect(h.closes).toHaveLength(0)
  expect(result).toEqual({})
  expect(result.text).toBeUndefined()
})

// Scenario: /agentflow-kenobi closes the pane when it is open        (B-06)
test('/agentflow-kenobi closes the pane when it is open', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.panes.push({
    id: PANE_ID,
    title: PANE_TITLE,
    isShown: true,
    isFocused: false,
    isPlaced: true,
  })

  const result = await h.run()

  expect(h.closes).toHaveLength(1)
  expect(h.closes[0]).toMatchObject({ id: PANE_ID })
  expect(h.opens).toHaveLength(0)
  expect(result).toEqual({})
})

// Scenario: A close by the person is handled                         (B-07)
test('A close by the person is handled', async ($, on) => {
  const h = harness($, on)
  await start($)
  await h.run()
  expect(h.opens).toHaveLength(1)

  h.personCloses()
  await h.run()

  expect(h.opens).toHaveLength(2)
  expect(h.opens[1]).toMatchObject({ id: PANE_ID })
  expect(h.closes).toHaveLength(0)
})

// Scenario Outline: The toggle stays correct after a hot reload      (B-08)
const HOT_RELOAD_ROWS = [
  { listing: 'lists', call: '$.ui.close' },
  { listing: 'does not list', call: '$.ui.open' },
] as const

for (const row of HOT_RELOAD_ROWS) {
  test(`The toggle stays correct after a hot reload [${row.listing} -> ${row.call}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await h.run()
    expect(h.opens).toHaveLength(1)

    // The module hot-reloads: session.start runs again, $.state is kept.
    await start($)
    if (row.listing === 'does not list') h.personCloses()
    await h.run()

    if (row.call === '$.ui.close') {
      expect(h.closes).toHaveLength(1)
      expect(h.closes[0]).toMatchObject({ id: PANE_ID })
      expect(h.opens).toHaveLength(1)
    } else {
      expect(h.opens).toHaveLength(2)
      expect(h.opens[1]).toMatchObject({ id: PANE_ID })
      expect(h.closes).toHaveLength(0)
    }
  })
}

// Scenario: The pane keeps its identity across a hot reload          (B-09)
test('The pane keeps its identity across a hot reload', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({
    source: 'startup',
    session_title: 'test',
    agent_type: 'boss',
  })

  // The module hot-reloads: session.start runs again, classic.SessionStart does
  // not, and $.state is kept. Nothing else tells the mod the name or the agent.
  await start($)

  expect(h.lastStatus()).toBe('agent boss · session test')
  await eachSurface($, tree => {
    expect(rowText(tree, 'Session name')).toContain('test')
    expect(rowText(tree, 'Root agent')).toContain('boss')
  })
})

// Scenario Outline: The toggle and the identity stay correct after /clear and
// /resume                                                             (B-10)
// The kit cannot run the built-in /clear or /resume: the SessionStart each
// raises is what the mod hears, so the test raises it.
const SESSION_CHANGE_ROWS = [
  { command: '/clear', source: 'clear', title: 't1', listing: 'lists', call: '$.ui.close' },
  { command: '/clear', source: 'clear', title: 't1', listing: 'does not list', call: '$.ui.open' },
  { command: '/resume', source: 'resume', title: 't2', listing: 'lists', call: '$.ui.close' },
  { command: '/resume', source: 'resume', title: 't2', listing: 'does not list', call: '$.ui.open' },
] as const

for (const row of SESSION_CHANGE_ROWS) {
  test(`The toggle and the identity stay correct after /clear and /resume [${row.command} | ${row.source} | ${row.title} | ${row.listing} | ${row.call}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await h.run()
    expect(h.opens).toHaveLength(1)

    await $.classic.SessionStart({
      source: row.source,
      session_title: row.title,
    })
    if (row.listing === 'does not list') h.personCloses()
    await h.run()

    if (row.call === '$.ui.close') {
      expect(h.closes).toHaveLength(1)
      expect(h.closes[0]).toMatchObject({ id: PANE_ID })
      expect(h.opens).toHaveLength(1)
    } else {
      expect(h.opens).toHaveLength(2)
      expect(h.opens[1]).toMatchObject({ id: PANE_ID })
      expect(h.closes).toHaveLength(0)
    }
    await eachSurface($, tree => {
      expect(rowText(tree, 'Session name')).toContain(row.title)
    })
  })
}

// The kit cannot reset $.state, so the replace-on-each-event case is run as a
// sequence: a title set by one SessionStart is gone after the next one that
// carries none, and the session id is read again from the engine.
const NEW_SESSION_ID = '9d8e7f6a-1111-4111-8111-111111111111'
const NEW_SHORT_ID = '9d8e7f6a'

for (const source of ['clear', 'resume'] as const) {
  test(`A later SessionStart drops the earlier title and re-reads the session id [${source}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await $.classic.SessionStart({ source: 'startup', session_title: 't1' })
    expect(h.lastStatus()).toBe('agent (no agent) · session t1')

    h.sessionId = NEW_SESSION_ID
    await $.classic.SessionStart({ source })

    expect(h.lastStatus()).toBe(`agent (no agent) · session id ${NEW_SHORT_ID}`)
    await eachSurface($, tree => {
      expect(rowText(tree, 'Session name')).not.toContain('t1')
      expect(textOf(tree)).not.toContain('Session name')
      expect(textOf(tree)).not.toContain('t1')
      expect(textOf(tree)).not.toContain('Session id')
      expect(textOf(tree)).not.toContain(NEW_SESSION_ID)
      expect(textOf(tree)).not.toContain(SESSION_ID)
    })
  })
}

// Scenario: The custom session name is shown when one is set         (B-11)
test('The custom session name is shown when one is set', async ($, on) => {
  harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', session_title: 'test' })

  await eachSurface($, tree => {
    const row = rowText(tree, 'Session name')
    expect(row).toContain('Session name')
    expect(row).toContain('test')
  })
})

// Scenario: No session row is shown when no custom name is set      (B-12)
test('No session row is shown when no custom name is set', async ($, on) => {
  const h = harness($, on)
  h.sessionId = SESSION_ID
  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  await eachSurface($, tree => {
    expect(textOf(tree)).not.toContain('Session id')
    expect(textOf(tree)).not.toContain('Session name')
    expect(textOf(tree)).not.toContain(SESSION_ID)
    expect(rowText(tree, 'Root agent')).toContain('Root agent')
    expect(rowText(tree, 'Boss')).toContain('Boss')
  })
})

// Scenario: An empty session_title counts as not set                 (B-13)
test('An empty session_title counts as not set', async ($, on) => {
  harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', session_title: '' })

  await eachSurface($, tree => {
    expect(textOf(tree)).not.toContain('Session id')
    expect(textOf(tree)).not.toContain('Session name')
    expect(textOf(tree)).not.toContain(SESSION_ID)
  })
})

// Scenario: The root agent comes from agent_type                     (B-14)
test('The root agent comes from agent_type', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'other'
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })

  await eachSurface($, tree => {
    const row = rowText(tree, 'Root agent')
    expect(row).toContain('Root agent')
    expect(row).toContain('boss')
    expect(row).not.toContain('other')
  })
})

// Scenario: The root agent falls back to $.session.info().agentType  (B-15)
test('The root agent falls back to $.session.info().agentType', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  await eachSurface($, tree => {
    const row = rowText(tree, 'Root agent')
    expect(row).toContain('Root agent')
    expect(row).toContain('boss')
  })
})

// Scenario: The "(no agent)" label is shown when neither is set      (B-16)
test('The "(no agent)" label is shown when neither is set', async ($, on) => {
  const h = harness($, on)
  h.agentType = undefined
  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  await eachSurface($, tree => {
    const row = rowText(tree, 'Root agent')
    expect(row).toContain('Root agent')
    expect(row).toContain('(no agent)')
  })
})

// Scenario: The status line shows the agent and the custom name      (B-17)
test('The status line shows the agent and the custom name', async ($, on) => {
  const h = harness($, on)
  const text = 'agent boss · session test'

  await start($)
  await $.classic.SessionStart({
    source: 'startup',
    session_title: 'test',
    agent_type: 'boss',
  })
  expect(h.lastStatus()).toBe(text)

  // session.start on a hot reload sets it again from the kept identity.
  await start($)
  expect(h.lastStatus()).toBe(text)
})

// Scenario: The status line shows a short session id when no custom name is
// set                                                                 (B-18)
test('The status line shows a short session id when no custom name is set', async ($, on) => {
  const h = harness($, on)
  h.sessionId = SESSION_ID
  h.agentType = undefined

  await start($)

  expect(h.statuses).toContain(`agent (no agent) · session id ${SHORT_ID}`)
  expect(h.lastStatus()).toBe(`agent (no agent) · session id ${SHORT_ID}`)
})

// Scenario: The status line does not depend on the pane              (B-19)
test('The status line does not depend on the pane', async ($, on) => {
  const h = harness($, on)
  await start($)
  const before = h.statuses.slice()
  expect(before.length).toBeGreaterThan(0)

  await h.run()
  await h.run()

  // Opened, then closed: the command touched the pane, never the status line.
  expect(h.opens).toHaveLength(1)
  expect(h.closes).toHaveLength(1)
  expect(h.statuses).toEqual(before)
})

// Scenario: A nested agent's card hangs under its parent             (B-39)
test('B-39 A nested agent\'s card hangs under its parent', async ($, on) => {
  const h = harness($, on)
  const agent = (id: string, name: string, type: string, status: AgentInfo['status'], parentId?: string): AgentInfo => ({
    id,
    name,
    description: name,
    type,
    status,
    ...(parentId === undefined ? {} : { parentId }),
    kind: 'local_agent',
    taskStatus: status === 'waiting' ? 'completed' : 'running',
    label: name,
    startTime: 0,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
  })
  h.agents = [
    agent('coder-1', 'Coder', 'coder', 'running', 'lead-1'),
    agent('docs-1', 'Docs', 'docs', 'running'),
    agent('lead-1', 'Coding Lead', 'coding-lead', 'waiting'),
  ]

  await start($)
  await h.run()

  // The drawn elements carry their `key` as `props.key`.
  const elems = (node: any): any[] =>
    (node && Array.isArray(node.children) ? node.children : []).filter((k: any) => k !== null && typeof k === 'object')
  const findKey = (node: any, key: string): any => {
    if (node === null || typeof node !== 'object') return undefined
    if (node.props?.key === key) return node
    for (const kid of elems(node)) {
      const hit = findKey(kid, key)
      if (hit) return hit
    }

    return undefined
  }
  const keysOf = (node: any) => elems(node).map(kid => kid.props?.key)
  const found = (tree: any, key: string, surface: string): any => {
    const node = findKey(tree, key)
    expect(`(${surface}) the Box keyed "${key}" drawn = ${node !== undefined}`).toBe(`(${surface}) the Box keyed "${key}" drawn = true`)

    return node
  }
  const lines = (tree: any, key: string, surface: string) => textOf(found(tree, key, surface)).split('\n')
  const bar = '│  '
  const blank = '   '

  await eachSurface($, (tree, surface) => {
    const cards: { name: string; width: number }[] = []
    const visit = (node: any) => {
      if (node === null || typeof node !== 'object') return
      if (node.type === 'Box' && node.props?.mono) {
        const top = textOf(node).split('\n')[0] ?? ''
        const match = /^╭─* (.+) ─*╮$/.exec(top)
        if (match?.[1]) cards.push({ name: match[1], width: top.length })
      }
      for (const child of Array.isArray(node.children) ? node.children : []) visit(child)
    }
    visit(tree)

    expect(cards.map(card => card.name)).toEqual(['Boss', 'Docs', 'Coding Lead', 'Coder'])
    expect(cards.map(card => card.width)).toEqual([40, 37, 37, 34])

    // The Coder branch sits inside the Coding Lead branch, after its card, and
    // is no child of the tree.
    const lead = found(tree, 'branch-lead-1', surface)
    expect(keysOf(elems(lead)[1])).toEqual(['card-lead-1', 'branch-coder-1'])
    expect(keysOf(found(tree, 'tree', surface))).toEqual(['branch-docs-1', 'branch-lead-1'])

    expect(lines(tree, 'gutter-docs-1', surface)).toEqual([bar, '├─ ', bar, bar, bar])
    expect(lines(tree, 'gutter-lead-1', surface)).toEqual([bar, '└─ ', ...Array(8).fill(blank)])
    expect(lines(tree, 'gutter-coder-1', surface)).toEqual([bar, '└─ ', blank, blank, blank])
    expect(textOf(found(tree, 'card-lead-1', surface)).split('\n')[1]).toBe(`│ ${'coding-lead · waiting'.padEnd(33)} │`)
  })
})
