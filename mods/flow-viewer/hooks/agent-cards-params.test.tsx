// Input-space tests for the flow-viewer agent cards: B-41 (a report flows back
// up the line), B-42 (fallbacks for missing fields), B-44 (a long or padded
// message is cut), B-45 (spawns that make no card), B-46 (a hot reload rebuilds
// the cards), B-51 (the cap), B-55 (an unusable pane_columns), B-56 (a resume
// refreshes the card in place) and B-59 (a card that cannot be drawn on the grid
// uses a bordered Box). Written before the cards exist.
//
// Self-contained: the harness and helpers are copied from register.test.tsx and
// boss-params.test.tsx. `claude plugin test <folder>` loads the plugin under test
// from its manifest, so this file imports nothing of the mod. Each test hands the
// engine its own `$` and an `on` whose hooks stand beneath the mod: they stand
// for the engine and answer the calls the mod makes.
//
// Doubles used by every test (see `harness`):
//   - a person closing the pane is not needed here;
//   - a hot reload is a second `$.session.start` with `$.state` kept;
//   - the drawn tree is read through `ui.drawn()`; the kit exposes an element's
//     `key` as `props.key` there, so cards are located by key.
//
// Row labels: every table row is its own test, named `B-nn <title> [<row>]`, so
// a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'

const PLUGIN = 'flow-viewer'
const COMMAND = 'agentflow-kenobi'
const PANE_ID = 'flow'
const PANE_TITLE = 'Pipeline flow'
const SESSION_ID = '3f2c9a1b-0000-4000-8000-000000000000'
const SURFACES = ['terminal', 'desktop'] as const
const PROVIDER = { plugin: 'engine', tier: 'core' }

function paneProps(columns: number) {
  return {
    title: PANE_TITLE,
    isFocused: false,
    bodyColumns: columns,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  } as const
}

// The hooks beneath the mod. `h` records what the mod called and holds what the
// test lets the engine answer (the open panes, the agent list, the spawn answer).
function harness($: any, on: any) {
  const h: any = {
    opens: [] as any[],
    panes: [] as any[],
    agents: [] as any[],
    spawnAnswer: { model: 'test-model' } as any,
  }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', (_: any, e: any) => {
    h.opens.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)
    h.panes.push({ id: e.id, title: e.title ?? e.id, isShown: true, isFocused: false, isPlaced: true })

    return { value: { isPlaced: true } }
  })
  on('ui.close', (_: any, e: any) => {
    h.panes = h.panes.filter((p: any) => p.id !== e.id)

    return { value: undefined }
  })
  on('ui.panes', () => ({ value: h.panes.slice() }))
  // agent.list answers with the { value } wrapper; agent.spawn and agent.report
  // answer with the event's own result.
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('session.id', () => ({ value: SESSION_ID }))
  on('session.info', () => ({ value: { transcriptPath: '' } }))

  // The person runs the command.
  h.run = () =>
    $.command.run({
      command: COMMAND,
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 120 },
    })

  return h
}

function start($: any) {
  return $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
}

// An $.agent.list() entry with every field AgentInfo requires.
function agentInfo(id: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type: 'architect',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'work',
    startTime: 0,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...over,
  }
}

// The main loop (no parentAgentId unless `over` gives one) spawns `agentId`;
// the engine answers it.
function spawn($: any, h: any, agentId: string | undefined, over: any = {}) {
  h.spawnAnswer = agentId === undefined ? { model: 'test-model' } : { model: 'test-model', agentId }

  return $.agent.spawn({
    prompt: 'go',
    description: 'work',
    subagentType: 'architect',
    ...over,
  })
}

function report($: any, agentId: string, status: string, text: string, over: any = {}) {
  return $.agent.report({
    agentId,
    subagentType: 'architect',
    provider: PROVIDER,
    status,
    text,
    ...over,
  })
}

// ---- Drawn-tree helpers ----

// All text under a drawn node, in document order.
function textOf(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(textOf).join('')
}

// The element children of a drawn node.
function kids(node: any): any[] {
  const all = node && Array.isArray(node.children) ? node.children : []

  return all.filter((k: any) => k !== null && typeof k === 'object')
}

// The first element under `node` (itself included) whose props.key is `key`.
function findKey(node: any, key: string): any | undefined {
  if (node === null || typeof node !== 'object') return undefined
  if (node.props?.key === key) return node
  for (const kid of kids(node)) {
    const hit = findKey(kid, key)
    if (hit) return hit
  }

  return undefined
}

// Every element under `node` whose props.key starts with `prefix`, in document order.
function keyedWith(node: any, prefix: string): any[] {
  const out: any[] = []
  const walk = (n: any) => {
    if (n === null || typeof n !== 'object') return
    if (typeof n.props?.key === 'string' && n.props.key.startsWith(prefix)) out.push(n)
    for (const kid of kids(n)) walk(kid)
  }
  walk(node)

  return out
}

// What the Box keyed "tree" holds, one entry per child: a Box's key, or a
// Text's text as `Text:<text>`.
function treeChildren(tree: any): string[] {
  const box = findKey(tree, 'tree')
  if (!box) return ['<no Box keyed "tree">']

  return kids(box).map(k => (typeof k.props?.key === 'string' ? k.props.key : `${k.type}:${textOf(k)}`))
}

// The lines of the card keyed `card-<id>`; five marker lines when none is drawn.
function cardLines(tree: any, id: string): string[] {
  const card = findKey(tree, `card-${id}`)

  return card ? textOf(card).split('\n') : Array(5).fill(`<no card-${id} drawn>`)
}

function gutterLines(tree: any, id: string): string[] {
  const gutter = findKey(tree, `gutter-${id}`)

  return gutter ? textOf(gutter).split('\n') : Array(5).fill(`<no gutter-${id} drawn>`)
}

// "card line X": "│ " + X padded with spaces to (card width - 4) + " │".
const cardLine = (width: number, text: string) => `│ ${text.padEnd(width - 4)} │`

// The top line of a drawn card of `width` with `title` (RR-9).
function topLine(width: number, title: string): string {
  const inside = width - 2
  const t = title.slice(0, inside - 2).trimEnd()
  const space = inside - t.length - 2
  const left = Math.floor(space / 2)

  return `╭${'─'.repeat(left)} ${t} ${'─'.repeat(space - left)}╮`
}

// Draws the pane at `columns` on each surface and hands each tree to `check`.
async function eachSurface($: any, check: (tree: any, surface: string) => void, columns = 40) {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface,
      component: 'Pane',
      requestId: PANE_ID,
      props: paneProps(columns),
    })
    const tree = await ui.drawn()
    await ui.unmount()
    check(tree, surface)
  }
}

// ---- B-41 ----
// Scenario Outline: A report flows back up the line
const REPORT_ROWS = [
  { parent: 'the main loop', id: 'a-1', parentField: 'absent', status: 'completed', type: 'architect', word: 'completed' },
  { parent: 'the main loop', id: 'a-1', parentField: 'absent', status: 'failed', type: 'architect', word: 'failed' },
  { parent: 'the main loop', id: 'a-1', parentField: 'absent', status: 'stopped', type: 'architect', word: 'stopped' },
  { parent: '"a-1"', id: 'c-1', parentField: '"a-1"', status: 'completed', type: 'coder', word: 'completed' },
] as const

for (const row of REPORT_ROWS) {
  test(`B-41 A report flows back up the line [${row.parent} | ${row.id} | ${row.parentField} | ${row.status} | ${row.type} | ${row.word}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    const nested = row.parent === '"a-1"'
    if (nested) {
      // First a-1 is spawned from the main loop, then "a-1" spawns "c-1".
      await spawn($, h, 'a-1', { subagentType: 'architect' })
      await spawn($, h, row.id, { subagentType: row.type, parentAgentId: 'a-1' })
    } else {
      await spawn($, h, row.id, { subagentType: row.type })
    }

    const result = await report($, row.id, row.status, 'Done: 3 files\nmore', {
      subagentType: row.type,
      ...(nested ? { parentAgentId: 'a-1' } : {}),
    })

    expect(result).toEqual({ text: 'Done: 3 files\nmore' })
    const width = nested ? 34 : 37
    await eachSurface($, tree => {
      const lines = cardLines(tree, row.id)
      expect(lines).toContain(cardLine(width, `${row.type} · ${row.word}`))
      expect(lines).toContain(cardLine(width, '◀ Done: 3 files'))
      expect(gutterLines(tree, row.id)[1]).toBe('└◀ ')
    })
  })
}

// ---- B-42 ----
// Scenario Outline: A card shows a fallback for each missing field
// `at` is the card line (0 = top, 1..3 = rows) that carries the shown text.
const FALLBACK_ROWS = [
  {
    fields: 'description "", name "scout", subagentType "Explore"',
    args: { description: '', name: 'scout', subagentType: 'Explore' },
    title: 'scout',
    at: 2,
    line: '(no description)',
  },
  {
    fields: 'description "", no name, subagentType "Explore"',
    args: { description: '', subagentType: 'Explore' },
    title: 'Explore',
    at: 2,
    line: '(no description)',
  },
  {
    fields: 'description "x", no name, subagentType ""',
    args: { description: 'x', subagentType: '' },
    title: 'agent',
    at: 1,
    line: 'agent · running',
  },
  {
    fields: 'description "x", subagentType "Explore", prompt ""',
    args: { description: 'x', subagentType: 'Explore', prompt: '' },
    title: 'Explore',
    at: 3,
    line: '▶ (no prompt)',
  },
] as const

for (const row of FALLBACK_ROWS) {
  test(`B-42 A card shows a fallback for each missing field [${row.fields} | ${row.title} | ${row.line}]`, async ($, on) => {
    const h = harness($, on)
    await start($)

    await spawn($, h, 'a-1', row.args)

    await eachSurface($, tree => {
      const lines = cardLines(tree, 'a-1')
      expect(lines[0]).toBe(topLine(37, row.title))
      expect(lines[row.at]).toBe(cardLine(37, row.line))
    })
  })
}

// ---- B-44 ----
// Scenario Outline: A long or padded message is cut
const CUT_ROWS = [
  {
    cols: 40,
    label: '300 x + newline + second',
    prompt: `${'x'.repeat(300)}\nsecond`,
    shown: `▶ ${'x'.repeat(30)}…`,
  },
  {
    cols: 200,
    label: '300 x + newline + second',
    prompt: `${'x'.repeat(300)}\nsecond`,
    shown: `▶ ${'x'.repeat(120)}${' '.repeat(71)}`,
  },
  {
    cols: 40,
    label: 'blank lines, tab and double spaces',
    prompt: '   \n\n  hello \t  world  \nnext',
    shown: `▶ hello world${' '.repeat(20)}`,
  },
] as const

for (const row of CUT_ROWS) {
  test(`B-44 A long or padded message is cut [${row.cols} | ${row.label} | ${row.shown.length} wide]`, async ($, on) => {
    const h = harness($, on)
    await start($)

    await spawn($, h, 'a-1', { subagentType: 'architect', prompt: row.prompt })

    await eachSurface($, tree => {
      const lines = cardLines(tree, 'a-1')
      expect(lines[3]).toBe(`│ ${row.shown} │`)
      expect(lines[3]?.length).toBe(row.cols - 3)
    }, row.cols)
  })
}

// ---- B-45 ----
// Scenario Outline: A spawn that starts nothing, or a teammate or workflow
// agent, makes no card
const NO_CARD_ROWS = [
  { extra: '', args: {}, answer: '{ deny: "no" }', result: { deny: 'no' } },
  { extra: '', args: {}, answer: '{ model: "m" } (no agentId)', result: { model: 'm' } },
  { extra: ', isTeammate true', args: { isTeammate: true }, answer: '{ model: "m", agentId: "t-1" }', result: { model: 'm', agentId: 't-1' } },
  {
    extra: ', workflow { runId: "wf_1", agentIndex: 1 }',
    args: { workflow: { runId: 'wf_1', agentIndex: 1 } },
    answer: '{ model: "m", agentId: "w-1" }',
    result: { model: 'm', agentId: 'w-1' },
  },
] as const

for (const row of NO_CARD_ROWS) {
  test(`B-45 A spawn that starts nothing, or a teammate or workflow agent, makes no card [no parentAgentId${row.extra} | ${row.answer}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    h.spawnAnswer = row.result

    // A denial may resolve to { deny } or reject; the tree is read either way.
    // The input is cast: the kit passes it through whole, and a real spawn
    // event's pinned fields (tool_use_id, provider, ...) play no part here.
    await $.agent
      .spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...row.args } as any)
      .catch(() => undefined)

    await eachSurface($, tree => {
      expect(treeChildren(tree).filter(k => k.startsWith('branch-'))).toEqual([])
      expect(treeChildren(tree)).not.toContain('<no Box keyed "tree">')
    })
  })
}

// ---- B-46 ----
// Scenario Outline: A hot reload rebuilds the cards from $.agent.list()
const CARD_BOX_COLUMNS = 40
const reloadAgent = (id: string, over: any = {}) =>
  agentInfo(id, { type: id === 'c-1' ? 'coder' : 'architect', ...over })

const RELOAD_ROWS = [
  {
    listing: 'a-1 running, c-1 under a-1 completed',
    agents: () => [reloadAgent('a-1'), reloadAgent('c-1', { parentId: 'a-1', status: 'completed', taskStatus: 'completed' })],
    check: (tree: any) => {
      const a1 = cardLines(tree, 'a-1')
      expect(a1[1]).toBe(cardLine(37, 'architect · running'))
      expect(a1[3]).toBe(cardLine(37, '▶ go'))
      const c1 = cardLines(tree, 'c-1')
      expect(c1[1]).toBe(cardLine(34, 'coder · completed'))
      expect(c1[3]).toBe(cardLine(34, '▶ fix'))
      expect(findKey(findKey(tree, 'branch-a-1'), 'card-c-1')).toBeDefined()
    },
  },
  {
    listing: 'a-1 waiting, c-1 under a-1 killed',
    agents: () => [reloadAgent('a-1', { status: 'waiting' }), reloadAgent('c-1', { parentId: 'a-1', status: 'killed', taskStatus: 'killed' })],
    check: (tree: any) => {
      expect(cardLines(tree, 'a-1')[1]).toBe(cardLine(37, 'architect · waiting'))
      expect(cardLines(tree, 'c-1')[1]).toBe(cardLine(34, 'coder · stopped'))
    },
  },
  {
    listing: 'no agent',
    agents: () => [],
    check: (tree: any) => {
      expect(treeChildren(tree)).not.toContain('<no Box keyed "tree">')
      expect(keyedWith(tree, 'card-')).toEqual([])
    },
  },
  {
    listing: 't-1 teammate running',
    agents: () => [reloadAgent('t-1', { kind: 'in_process_teammate' })],
    check: (tree: any) => {
      expect(treeChildren(tree)).not.toContain('<no Box keyed "tree">')
      expect(keyedWith(tree, 'card-')).toEqual([])
    },
  },
  {
    listing: 'n-9 running, description "late"',
    agents: () => [reloadAgent('n-9', { type: 'coder', description: 'late', label: 'late' })],
    check: (tree: any) => {
      expect(keyedWith(tree, 'card-').map(c => c.props.key)).toEqual(['card-n-9'])
      const lines = cardLines(tree, 'n-9')
      expect(lines[1]).toBe(cardLine(37, 'coder · running'))
      expect(lines[2]).toBe(cardLine(37, 'late'))
      expect(lines[3]).toBe(cardLine(37, ''))
      expect(gutterLines(tree, 'n-9')[1]).toBe('└─ ')
    },
  },
] as const

for (const row of RELOAD_ROWS) {
  test(`B-46 A hot reload rebuilds the cards from $.agent.list() [${row.listing}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'go' })
    await spawn($, h, 'c-1', { subagentType: 'coder', prompt: 'fix', parentAgentId: 'a-1' })

    // The module hot-reloads: session.start runs again, $.state is kept.
    h.agents = row.agents()
    await start($)

    await eachSurface($, tree => row.check(tree), CARD_BOX_COLUMNS)
  })
}

// ---- B-51 ----
// Scenario Outline: The cap drops the oldest finished leaf
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `a-${from + i}`)
const branches = (ids: string[]) => ids.map(id => `branch-${id}`)

const CAP_ROWS = [
  {
    setup: 'a-1 to a-12 spawned by the main loop, each reported completed',
    arrange: async ($: any, h: any) => {
      for (const id of range(1, 12)) await spawn($, h, id)
      for (const id of range(1, 12)) await report($, id, 'completed', 'done')
    },
    next: 'a-13',
    holdsChild: false,
    expected: [...branches(range(2, 13)), 'Text:… 1 finished agent not shown'],
  },
  {
    setup: 'a-1 to a-12 spawned by the main loop, none reported',
    arrange: async ($: any, h: any) => {
      for (const id of range(1, 12)) await spawn($, h, id)
    },
    next: 'a-13',
    holdsChild: false,
    expected: branches(range(1, 13)),
  },
  {
    setup: 'a-1 spawned c-1 (running), main loop spawned a-2 to a-11, a-1 to a-11 reported completed',
    arrange: async ($: any, h: any) => {
      await spawn($, h, 'a-1')
      await spawn($, h, 'c-1', { parentAgentId: 'a-1' })
      for (const id of range(2, 11)) await spawn($, h, id)
      for (const id of range(1, 11)) await report($, id, 'completed', 'done')
    },
    next: 'a-12',
    holdsChild: true,
    expected: ['branch-a-1', ...branches(range(3, 12)), 'Text:… 1 finished agent not shown'],
  },
] as const

for (const row of CAP_ROWS) {
  test(`B-51 The cap drops the oldest finished leaf [${row.setup} | new ${row.next}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await row.arrange($, h)

    await spawn($, h, row.next)

    await eachSurface($, tree => {
      expect(treeChildren(tree)).toEqual(row.expected)
      if (row.holdsChild) {
        // a-1 is finished but is the parent of running c-1, so it stays.
        expect(findKey(findKey(tree, 'branch-a-1'), 'card-c-1')).toBeDefined()
      }
    })
  })
}

// ---- B-55 ----
// Scenario Outline: An unusable pane_columns value falls back to 96
// The kit validates options against the manifest (userConfig pane_columns,
// number, min 24) and refuses to load the mod for 12 and 23 ("Pane width must be
// at least 24"), so those two values cannot be exercised here. It accepts 24.5,
// so that row runs; the unset option and the smallest usable value, 24, are
// beside it.
const COLUMN_ROWS = [
  { value: '24.5', options: { pane_columns: 24.5 }, columns: 96 },
  { value: 'unset', options: {}, columns: 96 },
  { value: '24 (smallest usable)', options: { pane_columns: 24 }, columns: 24 },
] as const

for (const row of COLUMN_ROWS) {
  test(`B-55 An unusable pane_columns value falls back to 96 [${row.value} -> columns ${row.columns}]`, { options: row.options }, async ($, on) => {
    const h = harness($, on)
    await start($)

    await h.run()

    expect(h.opens).toHaveLength(1)
    expect(h.opens[0]).toMatchObject({ id: PANE_ID, columns: row.columns })
  })
}

// ---- B-56 ----
// Scenario Outline: A resume refreshes the card in place
const RESUME_ROWS = [
  { prompt: 'again', message: '▶ again' },
  { prompt: '', message: '◀ done' },
] as const

for (const row of RESUME_ROWS) {
  test(`B-56 A resume refreshes the card in place [prompt "${row.prompt}" -> ${row.message}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, 'a-1', { prompt: 'go' })
    await spawn($, h, 'a-2')
    await report($, 'a-1', 'completed', 'done')

    await spawn($, h, 'a-1', { prompt: row.prompt, resume: { agentId: 'a-1' } })

    await eachSurface($, tree => {
      const children = treeChildren(tree)
      expect(children).toEqual(['branch-a-1', 'branch-a-2'])
      expect(keyedWith(tree, 'branch-a-1')).toHaveLength(1)
      const lines = cardLines(tree, 'a-1')
      expect(lines[1]).toBe(cardLine(37, 'architect · running'))
      expect(lines[3]).toBe(cardLine(37, row.message))
    })
  })
}

// ---- B-59 ----
// Scenario Outline: A card that cannot be drawn on the grid uses a bordered Box
// (row 1 fails the printable-ASCII test; row 2 has W = 10 < 11)
const FALLBACK_CARD_ROWS = [
  { cols: 40, description: 'Café cards' },
  { cols: 13, description: 'Design cards' },
] as const

for (const row of FALLBACK_CARD_ROWS) {
  test(`B-59 A card that cannot be drawn on the grid uses a bordered Box [${row.cols} | ${row.description}]`, async ($, on) => {
    const h = harness($, on)
    await start($)

    await spawn($, h, 'a-1', { subagentType: 'architect', description: row.description, prompt: 'go' })

    await eachSurface($, tree => {
      const card = findKey(tree, 'card-a-1')
      expect(card === undefined ? '<no card-a-1 drawn>' : card.type).toBe('Box')
      expect(card?.props?.borderStyle).toBe('round')
      expect(card?.props?.mono).toBeFalsy()
      const rows = kids(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end')
      expect(rows.map(textOf)).toEqual(['architect · running', row.description, '▶ go'])
      expect(gutterLines(tree, 'a-1')).toEqual(['│  ', '└▶ ', '   ', '   ', '   '])
    }, row.cols)
  })
}
