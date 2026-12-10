// Tests for the motion on the Flow Viewer's lines: B-80 (a prompt travels down
// to a new agent), B-81 (a report travels back up), B-82 (the route to a later
// sibling), B-83 (a long route stays under 1.5 s), B-84 (a finished message is
// not replayed), B-85 (a message without a timestamp does not move), B-86
// (several messages at once), B-87 (a report replaces a prompt in flight), B-88
// (a node dropped by the cap takes its packet with it, and a report that drops
// its own node), B-89 (reduced motion), B-90 (the motion setting off), B-91 (a
// surface without Client), B-92 (an unfocused window holds the frame), B-93 (a
// failed overlay falls back) and B-94 (the resting gutter is unchanged). Written
// before the motion exists: `hooks/pulse.tsx`, the overlay and the `motion`
// setting are the parts that do not exist yet.
//
// The harness and helpers come from hooks/harness.ts. `claude plugin test
// <folder>` loads the plugin under test from its manifest, so this file imports
// nothing of the mod. Each test hands the engine its own `$` and an `on` whose
// hooks stand beneath the mod.
//
// What the kit gives these tests (read from its types):
//   - `mock.clock(on, { now })` answers `$.clock.now()`, the clock the mod stamps
//     a message with. Without it `$.clock.now()` rejects ("no implementation for
//     clock.now"), so every test here installs one. It moves only with
//     `clock.advance`; the age of a message is how far the test moved it.
//   - the pane handle (`drawPane`) stays open across `ui.advance(ms)`, which moves
//     the frame clock of the overlay's timers; the hook clock and the frame clock
//     are two clocks, and a test moves both together when time passes. A pane is
//     opened after the state it starts from is built, so that no overlay instance
//     of an earlier moment is carried into the drawing under test.
//   - `ui.drawn({ in: 'pulse-<id>' })` reads what the surface module of that
//     Client drew; `ui.setMotionReduced` and `ui.setWindowFocused` set what the
//     module reads as `surface.isMotionReduced` and `surface.isWindowFocused`;
//     `$.ui.fault(...)` raises the engine's ui.fault.
//
// What it does not give: a view of the timers. "its timer has stopped" (B-80) and
// "starts no timer" (B-89) cannot be read from outside; the tests assert that the
// frames stay put when the frame clock runs on, which a running timer that draws
// nothing new would also satisfy.
//
// Lit cells: a lit cell is a bold run of the overlay's Text. `litCells` gives each
// with its row, column, glyph and colour, read in document order from the text
// (newline starts a row).
//
// Tests marked "regression guard" pass before the motion exists; the rest need the
// overlay and fail until it does.
import { expect, mock, test } from 'claude-code/testing'
import {
  baseHarness,
  drawPane,
  eachSurface as eachSurfaceWith,
  elems,
  findKey,
  start,
  textOf,
} from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }

// The hook clock reads T when a test starts; "older" state is built from
// T - 5000.
const T = 1_000_000
const FRAME = 50

const AGENT_FILE_AT = '/repo/.claude/agents'
const agentFile = (name: string, color: string) => `---\nname: ${name}\ncolor: ${color}\n---\nYou are ${name}.\n`
const BLUE = 'blue_FOR_SUBAGENTS_ONLY'
const GREEN = 'green_FOR_SUBAGENTS_ONLY'

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h` records what the mod called and holds what the test lets the
// engine answer.
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model' } as any
  // The agent files the engine can read, keyed by path suffix: architect is
  // blue and coder is green.
  h.files = {
    [`${AGENT_FILE_AT}/architect.md`]: agentFile('architect', 'blue'),
    [`${AGENT_FILE_AT}/coder.md`]: agentFile('coder', 'green'),
  } as Record<string, string>

  // When set, every message the mod stores loses its "at" (B-85).
  h.dropAt = false

  on('ui.status', () => ({ value: undefined }))
  on('state.set', (_: any, e: any, next: any) => {
    if (!h.dropAt || e.key !== 'agentNodes') return next(e)

    return next({
      ...e,
      value: e.value.map((node: any) => {
        if (node.message === undefined) return node
        const { at: _at, ...message } = node.message

        return { ...node, message }
      }),
    })
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })

  return h
}

// A test's world: the harness, the hook clock at `now`, the mod started.
async function world($: any, on: any, now = T) {
  const h = harness($, on)
  const clock = mock.clock(on, { now })
  await start($)

  return { h, clock }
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

// The main loop (no parentAgentId unless `over` gives one) spawns `agentId`; the
// engine answers it. The mod stamps the message with the hook clock.
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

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

// Every node, depth first.
function everyNode(node: any, out: any[] = []): any[] {
  if (node === null || typeof node !== 'object') return out
  out.push(node)
  for (const kid of elems(node)) everyNode(kid, out)

  return out
}

// The keys of every Client in a drawn tree, in document order.
const clientKeys = (tree: any): string[] => everyNode(tree).filter(n => n.type === 'Client').map(n => n.props?.key)

// The node keyed `key`, or a readable failure naming what was not drawn.
function must(node: any, what: string): any {
  expect(`${what} drawn = ${node !== undefined}`).toBe(`${what} drawn = true`)

  return node
}

const branchOf = (tree: any, id: string) => must(findKey(tree, `branch-${id}`), `the Box keyed "branch-${id}"`)
const gutterOf = (tree: any, id: string) => must(findKey(tree, `gutter-${id}`), `the Box keyed "gutter-${id}"`)
const gutterText = (tree: any, id: string): string[] => textOf(gutterOf(tree, id)).split('\n')

// The Clients a branch holds, as `Client:<key>`; `none` when it holds none.
function clientsInBranch(tree: any, id: string): string[] {
  const keys = clientKeys(branchOf(tree, id))

  return keys.length > 0 ? keys.map(k => `Client:${k}`) : ['none']
}

// What the overlay's Client drew: its lines, and the lit cells.
async function pulseTree(ui: any, id: string) {
  const tree = await ui.drawn()
  must(findKey(tree, `pulse-${id}`), `the Client keyed "pulse-${id}"`)

  return ui.drawn({ in: `pulse-${id}` })
}
const pulseLines = async (ui: any, id: string): Promise<string[]> => textOf(await pulseTree(ui, id)).split('\n')

type Lit = { row: number; col: number; ch: string; color?: string }

// The bold cells of a surface module's tree: the text read in document order,
// a newline starting the next row.
function litCells(tree: any): Lit[] {
  const out: Lit[] = []
  let row = 0
  let col = 0
  const walk = (node: any, bold: boolean, color: string | undefined) => {
    if (typeof node === 'string') {
      for (const ch of Array.from(node)) {
        if (ch === '\n') {
          row += 1
          col = 0
          continue
        }
        if (bold) out.push({ row, col, ch, ...(color === undefined ? {} : { color }) })
        col += 1
      }

      return
    }
    if (node === null || typeof node !== 'object') return
    const own = node.props?.color
    for (const kid of Array.isArray(node.children) ? node.children : []) {
      walk(kid, bold || node.props?.bold === true, typeof own === 'string' ? own : color)
    }
  }
  walk(tree, false, undefined)

  return out
}

// A lit cell as one readable string: `r1c1 ▶ blue_FOR_SUBAGENTS_ONLY`; `-` when
// the cell has no colour of its own.
const show = (c: Lit) => `r${c.row}c${c.col} ${c.ch} ${c.color ?? '-'}`
const lit = (row: number, col: number, ch: string, color: string) => `r${row}c${col} ${ch} ${color}`

// The lit cells of one Client.
const litOf = async (ui: any, id: string): Promise<string[]> => litCells(await pulseTree(ui, id)).map(show)

// The lit cells of every Client in the drawing, as `<id> <cell>`, in document
// order.
async function litAcross(ui: any): Promise<string[]> {
  const out: string[] = []
  for (const key of clientKeys(await ui.drawn())) {
    for (const c of litCells(await ui.drawn({ in: key }))) out.push(`${key.replace(/^pulse-/, '')} ${show(c)}`)
  }

  return out
}

// The resting gutter of a lone node of five rows.
const RESTING_DOWN = ['│  ', '└▶ ', '   ', '   ', '   ']

const eachSurface = ($: any, check: (tree: any, surface: string) => void) => eachSurfaceWith($, check)

// ---- B-80 ----
// Scenario: A prompt travels down to a newly spawned agent
test('B-80 A prompt travels down to a newly spawned agent', async ($, on) => {
  const { h } = await world($, on)
  const ui = await drawPane($, 'terminal')

  await spawn($, h, 'a-1', { prompt: 'go' })

  const tree = await ui.drawn()
  const branch = branchOf(tree, 'a-1')
  const kids = elems(branch)
  expect(kids.map(k => k.props?.key ?? k.type).slice(0, 2)).toEqual(['gutter-a-1', 'Box'])
  expect(kids).toHaveLength(3)
  expect(kids[2]).toMatchObject({
    type: 'Box',
    props: { mono: true, position: 'absolute', top: 0, left: 0, width: 3, height: 5 },
  })
  expect(clientKeys(kids[2])).toEqual(['pulse-a-1'])
  expect(clientKeys(tree)).toEqual(['pulse-a-1'])
  // The surface module is handed one transit, 3 cells long, so 150 ms.
  expect(findKey(tree, 'pulse-a-1').props.props.transits).toMatchObject([
    { id: `a-1:down:${T}`, dir: 'down', ageMs: 0, durationMs: 150, length: 3 },
  ])

  expect(await pulseLines(ui, 'a-1')).toEqual(['┃  ', '└─ ', '   ', '   ', '   '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(0, 0, '┃', BLUE)])

  await ui.advance(FRAME)
  expect(await pulseLines(ui, 'a-1')).toEqual(['│  ', '┗─ ', '   ', '   ', '   '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 0, '┗', BLUE)])

  await ui.advance(FRAME)
  expect(await pulseLines(ui, 'a-1')).toEqual(RESTING_DOWN)
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 1, '▶', BLUE)])

  await ui.advance(FRAME)
  expect(await pulseLines(ui, 'a-1')).toEqual(RESTING_DOWN)
  expect(await litOf(ui, 'a-1')).toEqual([])

  // The timer has stopped: the frame clock running on changes nothing. (The
  // timer itself cannot be read from here.)
  await ui.advance(1000)
  expect(await pulseLines(ui, 'a-1')).toEqual(RESTING_DOWN)
  expect(await litOf(ui, 'a-1')).toEqual([])
})

// ---- B-81 ----
// Scenario: A report travels back up to the parent
test('B-81 A report travels back up to the parent', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')

  await report($, 'a-1', 'completed', 'Done')

  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['│  ', '└◀ '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 1, '◀', BLUE)])
  expect(findKey(await ui.drawn(), 'pulse-a-1').props.props.transits).toMatchObject([
    { id: `a-1:up:${T}`, dir: 'up', ageMs: 0, durationMs: 150, length: 3 },
  ])

  await ui.advance(FRAME)
  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['│  ', '┗◀ '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 0, '┗', BLUE)])

  await ui.advance(FRAME)
  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['┃  ', '└◀ '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(0, 0, '┃', BLUE)])

  await ui.advance(FRAME)
  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['│  ', '└◀ '])
  expect(await litOf(ui, 'a-1')).toEqual([])
})

// ---- B-82 ----
// Scenario: The route to a later sibling runs down the shared line
test('B-82 The route to a later sibling runs down the shared line', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')

  await spawn($, h, 'a-2')

  // 8 cells at 50 ms each: rows 0 to 4 of a-1's gutter, rows 0 and 1 of a-2's,
  // then the arrow cell. a-1 is no longer the last sibling, so its row 1 reads
  // "├" and the packet lights it as "┠".
  const route = [
    ['a-1', 0, 0, '┃'],
    ['a-1', 1, 0, '┠'],
    ['a-1', 2, 0, '┃'],
    ['a-1', 3, 0, '┃'],
    ['a-1', 4, 0, '┃'],
    ['a-2', 0, 0, '┃'],
    ['a-2', 1, 0, '┗'],
    ['a-2', 1, 1, '▶'],
  ] as const
  expect(findKey(await ui.drawn(), 'pulse-a-2').props.props.transits).toMatchObject([
    { id: `a-2:down:${T}`, dir: 'down', ageMs: 0, durationMs: 400, length: 8 },
  ])
  for (const [step, [id, row, col, ch]] of route.entries()) {
    if (step > 0) await ui.advance(FRAME)
    expect(`after ${step * FRAME} ms: ${(await litAcross(ui)).join(' | ')}`).toBe(
      `after ${step * FRAME} ms: ${id} ${lit(row, col, ch, BLUE)}`,
    )
  }

  // The packet arrived: nothing is lit, and the arrow rests.
  await ui.advance(FRAME)
  expect(await litAcross(ui)).toEqual([])
  expect((await pulseLines(ui, 'a-2')).slice(0, 2)).toEqual(['│  ', '└▶ '])
})

// ---- B-83 ----
// Scenario: A long route keeps its packet under 1.5 seconds
// The route to an agent is 3 + 5 * (the rows of the siblings before it), so 45
// cells is not a length a tree can have; the nearest is 43 (eight earlier
// siblings of one card each). Its 43 * 50 ms is over the 1500 ms cap.
test('B-83 A long route keeps its packet under 1.5 seconds', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  const earlier = ['s-1', 's-2', 's-3', 's-4', 's-5', 's-6', 's-7', 's-8']
  for (const id of earlier) await spawn($, h, id)
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')
  expect(clientKeys(await ui.drawn())).toEqual([])

  await spawn($, h, 'p-1')

  const length = 3 + 5 * earlier.length
  expect(length).toBe(43)
  expect(findKey(await ui.drawn(), 'pulse-p-1').props.props.transits).toMatchObject([
    { id: `p-1:down:${T}`, dir: 'down', ageMs: 0, durationMs: 1500, length },
  ])

  // The cell the head is on at index `at` of the route: five rows of each
  // earlier sibling's gutter, then rows 0 and 1 of p-1's, then its arrow cell.
  const cellAt = (at: number): string => {
    if (at >= length) return ''
    if (at < 5 * earlier.length) return `${earlier[Math.floor(at / 5)]} r${at % 5}c0`
    return ['p-1 r0c0', 'p-1 r1c0', 'p-1 r1c1'][at - 5 * earlier.length]!
  }
  const heads: string[] = []
  for (let t = 0; t <= 1500; t += FRAME) {
    if (t > 0) await ui.advance(FRAME)
    const seen = (await litAcross(ui)).map(cell => cell.replace(/ \S+ \S+$/, ''))
    heads.push(`t=${t}: ${seen.join(' | ')}`)
  }
  const expected: string[] = []
  for (let t = 0; t <= 1500; t += FRAME) expected.push(`t=${t}: ${cellAt(Math.floor((t * length) / 1500))}`)
  expect(heads).toEqual(expected)

  // At 1500 ms the packet has reached the arrow cell, which rests.
  expect((await pulseLines(ui, 'p-1')).slice(0, 2)).toEqual(['│  ', '└▶ '])
})

// ---- B-84 ----
// Scenario: A finished message is not replayed
// Regression guard: no Client is drawn today.
test('B-84 A finished message is not replayed', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)

  const check = (tree: any, where: string) => {
    expect(`${where}: ${clientsInBranch(tree, 'a-1').join(',')}`).toBe(`${where}: none`)
    expect(`${where}: ${gutterText(tree, 'a-1').join('|')}`).toBe(`${where}: ${RESTING_DOWN.join('|')}`)
  }

  // The pane is opened at T.
  const opened = await drawPane($, 'terminal')
  check(await opened.drawn(), 'pane opened')
  await opened.unmount()

  // The mod hot-reloads at T: a second session.start, the state kept.
  h.agents = [agentInfo('a-1')]
  await start($)
  const reloaded = await drawPane($, 'terminal')
  check(await reloaded.drawn(), 'after a hot reload')
  await reloaded.unmount()
})

// ---- B-85 ----
// Scenario: A message without a timestamp does not move
// Regression guard: no Client is drawn today. The state is written the way a
// version of the mod without timestamps stored it.
test('B-85 A message without a timestamp does not move', async ($, on) => {
  const { h } = await world($, on)
  // What the mod stores is rewritten beneath it, as the host would hand back
  // state a version without timestamps wrote: every message loses its "at".
  h.dropAt = true
  const ui = await drawPane($, 'terminal')

  await spawn($, h, 'a-1')

  // The node is there, with its message, and moves no packet.
  const tree = await ui.drawn()
  expect(gutterText(tree, 'a-1')).toEqual(RESTING_DOWN)
  expect(clientsInBranch(tree, 'a-1')).toEqual(['none'])
  expect(clientKeys(tree)).toEqual([])
})

// ---- B-86 ----
// Scenario: Several messages move at once
test('B-86 Several messages move at once', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')

  // a-1 reports at T, and main spawns a coder "a-2" 25 ms later.
  await report($, 'a-1', 'completed', 'Done')
  await clock.advance(25)
  await spawn($, h, 'a-2', { subagentType: 'coder' })

  // Two packets in a-1's gutter: a-1's report on its arrow cell, a-2's prompt on
  // the first cell of its route down. Each keeps its own message's colour.
  expect(await litOf(ui, 'a-1')).toEqual([lit(0, 0, '┃', GREEN), lit(1, 1, '◀', BLUE)])
  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['┃  ', '├◀ '])

  // 50 ms on, both heads are on row 1 of the column: the report coming up and the
  // prompt going down. The later message, a-2's prompt, wins the cell: its glyph
  // "┠" and its colour.
  await ui.advance(FRAME)
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 0, '┠', GREEN)])
})

// ---- B-87 ----
// Scenario: A report replaces a prompt still in flight
test('B-87 A report replaces a prompt still in flight', async ($, on) => {
  const { h, clock } = await world($, on)
  const ui = await drawPane($, 'terminal')
  await spawn($, h, 'a-1')
  await ui.advance(FRAME)
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 0, '┗', BLUE)])

  await clock.advance(50)
  await report($, 'a-1', 'completed', 'Done')

  // The down packet is gone; the up packet starts at the arrow cell.
  expect(findKey(await ui.drawn(), 'pulse-a-1').props.props.transits).toMatchObject([
    { id: `a-1:up:${T + 50}`, dir: 'up', ageMs: 0 },
  ])
  expect((await pulseLines(ui, 'a-1')).slice(0, 2)).toEqual(['│  ', '└◀ '])
  expect(await litOf(ui, 'a-1')).toEqual([lit(1, 1, '◀', BLUE)])
})

// ---- B-88 ----
// Scenario: A node dropped by the cap takes its packet with it
// The cap keeps 12 nodes. f-1 finishes first, ten more agents and then p-1 make
// 12; q-1 is the 13th and the cap drops f-1, the oldest finished leaf, while p-1's
// prompt is on its way down through f-1's gutter.
test('B-88 A node dropped by the cap takes its packet with it', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'f-1')
  await report($, 'f-1', 'completed', 'Done')
  const others = ['s-1', 's-2', 's-3', 's-4', 's-5', 's-6', 's-7', 's-8', 's-9', 's-10']
  for (const id of others) await spawn($, h, id)
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')

  // p-1 is the twelfth node: its route is 3 + 5 * 11 = 58 cells, 1500 ms.
  await spawn($, h, 'p-1')
  await ui.advance(500)
  await clock.advance(500)
  expect(clientKeys(await ui.drawn())).toContain('pulse-f-1')
  // 500 ms in: floor(500 * 58 / 1500) = 19, row 4 of the fourth gutter, s-3's.
  expect(await litAcross(ui)).toEqual([`s-3 ${lit(4, 0, '┃', BLUE)}`])

  // q-1, the thirteenth, makes the cap drop f-1.
  await spawn($, h, 'q-1')

  const tree = await ui.drawn()
  expect(`f-1 branch drawn = ${findKey(tree, 'branch-f-1') !== undefined}`).toBe('f-1 branch drawn = false')
  expect(clientKeys(tree)).not.toContain('pulse-f-1')
  // p-1's route is 53 cells now, and the packet carries on from its 500 ms:
  // floor(500 * 53 / 1500) = 17, row 2 of s-4's gutter (f-1's is gone).
  const lights = await litAcross(ui)
  expect(lights.filter(cell => !cell.startsWith('s-1 r0c0 '))).toEqual([`s-4 ${lit(2, 0, '┃', BLUE)}`])
  expect(findKey(tree, 'pulse-p-1').props.props.transits).toMatchObject([
    { id: `p-1:down:${T}`, dir: 'down', ageMs: 500, durationMs: 1500, length: 53 },
  ])
})

// Scenario: A node dropped by the cap takes its packet with it (a report that
// drops its own node)
// Thirteen agents are running, so the cap cannot drop any. The last one reports:
// it is the only finished leaf, so the report drops its own node, and its packet
// leaves with its card. This is the approved behaviour.
test('B-88 A report can drop its own node, and its packet leaves with the card', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  const ids = Array.from({ length: 13 }, (_, i) => `n-${i + 1}`)
  for (const id of ids) await spawn($, h, id)
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')
  const before = await ui.drawn()
  expect(`n-13 branch drawn = ${findKey(before, 'branch-n-13') !== undefined}`).toBe('n-13 branch drawn = true')

  await report($, 'n-13', 'completed', 'Done')

  const tree = await ui.drawn()
  expect(`n-13 branch drawn = ${findKey(tree, 'branch-n-13') !== undefined}`).toBe('n-13 branch drawn = false')
  expect(`Clients drawn = ${clientKeys(tree).join(',') || 'none'}`).toBe('Clients drawn = none')
  expect(await litAcross(ui)).toEqual([])
})

// ---- B-89 ----
// Scenario: Reduced motion shows the resting line
test('B-89 Reduced motion shows the resting line', async ($, on) => {
  const { h } = await world($, on)
  const ui = await drawPane($, 'terminal')
  await ui.setMotionReduced(true)

  await spawn($, h, 'a-1')

  expect(await pulseLines(ui, 'a-1')).toEqual(RESTING_DOWN)
  expect(await litOf(ui, 'a-1')).toEqual([])

  // No timer: the frame clock running on moves nothing. (The timer itself cannot
  // be read from here.)
  await ui.advance(FRAME)
  await ui.advance(1000)
  expect(await pulseLines(ui, 'a-1')).toEqual(RESTING_DOWN)
  expect(await litOf(ui, 'a-1')).toEqual([])
})

// ---- B-90 ----
// Scenario: The motion setting off shows the resting line
// Until plugin.json declares a `motion` setting the kit refuses the option.
test('B-90 The motion setting off shows the resting line', { options: { motion: false } }, async ($, on) => {
  const { h } = await world($, on)
  const ui = await drawPane($, 'terminal')

  await spawn($, h, 'a-1')

  const tree = await ui.drawn()
  expect(clientsInBranch(tree, 'a-1')).toEqual(['none'])
  expect(clientKeys(tree)).toEqual([])
  expect(gutterText(tree, 'a-1')).toEqual(RESTING_DOWN)
})

// ---- B-91 ----
// Scenario: A surface without Client shows the resting line
// Regression guard: no Client is drawn today. `mobile` has no Client in its
// element table.
test('B-91 A surface without Client shows the resting line', async ($, on) => {
  const { h } = await world($, on)
  const ui = await drawPane($, 'mobile')

  await spawn($, h, 'a-1')

  const tree = await ui.drawn()
  expect(clientsInBranch(tree, 'a-1')).toEqual(['none'])
  expect(clientKeys(tree)).toEqual([])
  expect(gutterText(tree, 'a-1')).toEqual(RESTING_DOWN)
})

// ---- B-92 ----
// Scenario: An unfocused window holds the frame while time runs on
// a-2's route is 8 cells, 400 ms. The window is away for 100 ms (2 cells).
test('B-92 An unfocused window holds the frame while time runs on', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')
  await spawn($, h, 'a-2')
  expect(await litAcross(ui)).toEqual([`a-1 ${lit(0, 0, '┃', BLUE)}`])

  await ui.setWindowFocused(false)
  const held = [await ui.drawn({ in: 'pulse-a-1' }), await ui.drawn({ in: 'pulse-a-2' })]
  await ui.advance(100)

  // No frame is drawn while the window is away.
  expect([await ui.drawn({ in: 'pulse-a-1' }), await ui.drawn({ in: 'pulse-a-2' })]).toEqual(held)

  // On focus the packet is where 100 ms of travel puts it: floor(100 * 8 / 400)
  // = 2, row 2 of a-1's gutter.
  await ui.setWindowFocused(true)
  expect(await litAcross(ui)).toEqual([`a-1 ${lit(2, 0, '┃', BLUE)}`])
})

// Scenario: An unfocused window holds the frame while time runs on (the packet
// arrives while the window is away: the resting line shows on focus)
test('B-92 An unfocused window shows the resting line when the packet arrived while it was away', async ($, on) => {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal')
  await spawn($, h, 'a-2')

  await ui.setWindowFocused(false)
  await ui.advance(450)
  await ui.setWindowFocused(true)

  expect(await litAcross(ui)).toEqual([])
  expect((await pulseLines(ui, 'a-2')).slice(0, 2)).toEqual(['│  ', '└▶ '])
})

// ---- B-93 ----
// Scenario: A failed overlay falls back to the resting line
test('B-93 A failed overlay falls back to the resting line', async ($, on) => {
  const { h, clock } = await world($, on)
  const ui = await drawPane($, 'terminal')
  await spawn($, h, 'a-1')
  // The overlay is there before it fails: this is what the fault is about.
  expect(clientKeys(await ui.drawn())).toEqual(['pulse-a-1'])

  await ($ as any).ui.fault({
    surface: 'terminal',
    component: 'Pane',
    requestId: 'flow',
    element: 'pulse-a-1',
    module: './pulse.tsx',
    phase: 'render',
    reason: 'the module failed without a message',
  })

  // Later redraws in this session draw no Client, though packets are in flight.
  await clock.advance(1000)
  await spawn($, h, 'a-2')
  const tree = await ui.drawn()
  expect(`Clients drawn = ${clientKeys(tree).join(',') || 'none'}`).toBe('Clients drawn = none')
  expect(gutterText(tree, 'a-2')).toEqual(RESTING_DOWN)
})

// ---- B-94 ----
// Scenario: The resting gutter is unchanged
// Regression guard: today the branch holds the gutter and the column and nothing
// else; once the overlay lies over the gutter, its text stays the same.
test('B-94 The resting gutter is unchanged', async ($, on) => {
  const { h } = await world($, on)

  // Each step is drawn on both surfaces; `seen` holds the gutter text read at it.
  const seen: Record<string, string> = {}
  const drawStep = (step: string) =>
    eachSurface($, (tree, surface) => {
      for (const id of ['a-1', 'a-2']) {
        const where = `(${surface}) ${step} ${id}`
        const branch = findKey(tree, `branch-${id}`)
        if (branch === undefined) continue
        const [gutter, column] = elems(branch)
        expect(`${where}: first child ${gutter?.props?.key}`).toBe(`${where}: first child gutter-${id}`)
        expect(gutter).toMatchObject({ type: 'Box', props: { key: `gutter-${id}`, mono: true, width: 3 } })
        expect(column).toMatchObject({ type: 'Box', props: { flexDirection: 'column' } })
        expect(`${where}: column holds card = ${findKey(column, `card-${id}`) !== undefined}`).toBe(
          `${where}: column holds card = true`,
        )
        seen[where] = textOf(gutter).split('\n').join('|')
      }
    })

  await spawn($, h, 'a-1')
  await drawStep('a-1 spawned')
  await spawn($, h, 'a-2')
  await drawStep('a-2 spawned')
  await report($, 'a-1', 'completed', 'Done')
  await drawStep('a-1 reported')

  const rows = (lines: string[]) => lines.join('|')
  for (const surface of ['terminal', 'desktop']) {
    expect(seen[`(${surface}) a-1 spawned a-1`]).toBe(rows(RESTING_DOWN))
    expect(seen[`(${surface}) a-2 spawned a-1`]).toBe(rows(['│  ', '├▶ ', '│  ', '│  ', '│  ']))
    expect(seen[`(${surface}) a-2 spawned a-2`]).toBe(rows(RESTING_DOWN))
    expect(seen[`(${surface}) a-1 reported a-1`]).toBe(rows(['│  ', '├◀ ', '│  ', '│  ', '│  ']))
    expect(seen[`(${surface}) a-1 reported a-2`]).toBe(rows(RESTING_DOWN))
  }
})
