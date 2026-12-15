// Input-space tests for the flow-viewer card layout: B-220 (the drop-order table
// of the bottom border for the unnamed coder) and B-226 (the unit-level input
// space of the layout: the drop-order steps on a role card, the level labels,
// the message wrap, and the worktree title tiers).
// Written before the new layout exists: a test that expects the new layout fails
// on the border or the line it asserts until the layout is built.
//
// This file imports only LANE (the gutter width) from ./packetRoutes. It drives the real pane through
// `register` (the kit loads the plugin from its manifest), with doubles beneath it
// that stand for the engine, as hooks/effort-params.test.tsx does.
//
// Card of width W: the pane is drawn with `paneProps(W + depth * LANE)`, where depth
// is the number of LANE-column gutters above the card (the Boss card is the root):
// a card spawned from the main loop is at depth 1, a coder under a lead at depth 2.
//
// Layout rule (the contract's), for a card of width W (inside = W - 2):
//   - both groups: `╰─ L ─…─ R ─╯` with at least one dash between; they fit when
//     inside >= L + R + 7 (L, R are the lengths of the two texts);
//   - the left group alone: `╰─ L ─…╯`; it fits when L <= inside - 4;
//   - neither: `╰─…─╯`, a plain run of dashes.
// Drop order, applied in turn until the border fits: 1 model full -> family;
// 2 model drops; 3 role status shortens to the text after the last `: ` (role
// cards only); 4 type drops (L = status alone); 5 the level drops; 6 status drops.
// The level label is one string ('high', 'set high'); there is no shortened label,
// the word "effort" never appears, and the model never comes back after it drops.
// Every table row is its own test, so a failing row names itself.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, cardLine, eachSurface, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own.
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model' } as any

  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))

  return h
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

const show = (surface: string, what: string, value: unknown) => `(${surface}) ${what} = ${JSON.stringify(value)}`

const linesOf = (card: any): string[] => (card ? textOf(card).split('\n') : ['<no card drawn>'])

// The last line of a card's text: its bottom border.
const bottomOf = (card: any): string => {
  const lines = linesOf(card)

  return lines[lines.length - 1] ?? ''
}

// The bottom border the layout rule gives a card of `width` columns:
//   both groups  `╰─ L ─…─ R ─╯`   (at least one dash between them)
//   left only    `╰─ L ─…╯`
//   neither      `╰─…─╯`
// `dash` is `─`, or `═` on a worktree card.
function border(width: number, left?: string, right?: string, dash = '─'): string {
  if (left === undefined) return `╰${dash.repeat(width - 2)}╯`
  if (right === undefined) return `╰${dash} ${left} ${dash.repeat(width - left.length - 5)}╯`

  return `╰${dash} ${left} ${dash.repeat(width - left.length - right.length - 8)} ${right} ${dash}╯`
}

// Spawns `id` from the main loop (a child of the Boss card).
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, status: string, text: string, over: any = {}) {
  return $.agent.report({ agentId, subagentType: 'architect', provider: PROVIDER, status, text, ...over })
}

// Draws the pane so the card `key` is `width` columns wide and hands each
// surface's card to `check`.
function drawn($: any, key: string, width: number, depth: number, check: (card: any, surface: string) => void) {
  return eachSurface($, (tree, surface) => check(findKey(tree, key), surface), paneProps(width + depth * LANE))
}

// ---- Text dimmed or not ----

// Whether each drawn string that contains `target` sits under a dimmed Text; the
// result is [] when the target is not drawn at all.
function dimmedStates(node: any, target: string, inheritedDim = false): boolean[] {
  if (typeof node === 'string') return node.includes(target) ? [inheritedDim] : []
  if (!node || typeof node !== 'object') return []
  const dim = inheritedDim || node.props?.dimColor === true

  return (Array.isArray(node.children) ? node.children : []).flatMap((kid: any) => dimmedStates(kid, target, dim))
}

// ---- B-220 ----
// Scenario Outline: the bottom border drops its parts in order as the card narrows
// The unnamed coder: slice S2, running, model claude-sonnet-5-5, level high.
// A coder under a lead is two gutters deep.
async function drawCoder($: any, h: any, width: number, check: (card: any, surface: string) => void) {
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S2: Add dot to border',
    prompt: 'Implement slice S2: move the type and status to the bottom border',
  })
  h.agents = [
    agentInfo('cl-1', { type: 'coding-lead', name: 'cl-1', description: 'implement' }),
    agentInfo('c-1', {
      type: 'coder',
      parentId: 'cl-1',
      description: 'S2: Add dot to border',
      model: 'claude-sonnet-5-5',
      lastRequest: { effort: 'high' },
    }),
  ]

  await drawn($, 'card-c-1', width, 2, check)
}

// Full model at 41 and wider, family 37 to 40, `high` beside the type 28 to 36,
// `running` beside `high` 20 to 27 (L = 'coder · running' (15), R = 'sonnet 5.5 ·
// high' (17), 'sonnet · high' (13), 'high' (4); both groups fit at cp(L) + cp(R) + 9).
const B220_ROWS: { width: number; left?: string; right?: string; drops: string }[] = [
  { width: 48, left: 'coder · running', right: 'sonnet 5.5 · high', drops: 'nothing dropped' },
  { width: 47, left: 'coder · running', right: 'sonnet 5.5 · high', drops: 'nothing dropped' },
  { width: 44, left: 'coder · running', right: 'sonnet 5.5 · high', drops: 'nothing dropped' },
  { width: 43, left: 'coder · running', right: 'sonnet 5.5 · high', drops: 'nothing dropped' },
  { width: 35, left: 'coder · running', right: 'high', drops: 'step 2: model dropped' },
  { width: 34, left: 'coder · running', right: 'high', drops: 'step 2: model dropped' },
  { width: 27, left: 'running', right: 'high', drops: 'step 4: type drops' },
  { width: 26, left: 'running', right: 'high', drops: 'step 4: type dropped' },
  { width: 20, left: 'running', right: 'high', drops: 'step 4 fits exactly' },
  { width: 19, left: 'running', drops: 'step 5: the level drops' },
  { width: 13, left: 'running', drops: 'step 5 fits exactly' },
  { width: 12, drops: 'step 6: status drops, plain border' },
  { width: 41, left: 'coder · running', right: 'sonnet 5.5 · high', drops: 'nothing dropped, exact fit' },
  { width: 40, left: 'coder · running', right: 'sonnet · high', drops: 'step 1: model to family' },
  { width: 37, left: 'coder · running', right: 'sonnet · high', drops: 'step 1 fits exactly' },
  { width: 36, left: 'coder · running', right: 'high', drops: 'step 2: model drops' },
  { width: 28, left: 'coder · running', right: 'high', drops: 'step 2 fits exactly, the type kept' },
]

B220_ROWS.forEach(({ width, left, right, drops }, at) => {
  const expected = border(width, left, right)

  test(`B-220 row ${at + 1}: unnamed coder (S2, running, claude-sonnet-5-5, level high) at ${width} columns (${drops}) -> the bottom border is "${expected}"`, async ($, on) => {
    const h = harness($, on)

    await drawCoder($, h, width, (card, surface) => {
      expect(show(surface, 'bottom border', bottomOf(card))).toBe(show(surface, 'bottom border', expected))
    })
  })
})

// ---- B-226: the drop-order steps on a role card ----
// Scenario Outline: the drop-order steps, with a role's first-line text
// A test-lead whose hand-back began `TEST-STATUS: GAPS`, model claude-sonnet-5-5,
// level high. The left text starts as `test-lead · TEST-STATUS: GAPS` (29); step 3
// shortens it to `test-lead · GAPS` (16); step 4 to `GAPS` (4). A card spawned from
// the main loop is one gutter deep. Each step is given at the width where it just
// fits (cp(L) + cp(R) + 9) and one column short of that (the next step): the full
// model at 55 and wider, the family 51 to 54, `GAPS` with `high` 42 to 50,
// `test-lead · GAPS` with `high` 29 to 41, `GAPS` with `high` 17 to 28.
async function drawRole($: any, h: any, type: string, firstLine: string, listing: any, width: number, check: (card: any, surface: string) => void) {
  await start($)
  await spawn($, h, 'r-1', { subagentType: type })
  await report($, 'r-1', 'completed', `${firstLine}\nGAP: B-1: nothing observable`, { subagentType: type })
  h.agents = [agentInfo('r-1', { type, ...listing })]

  await drawn($, 'card-r-1', width, 1, check)
}

const GAPS_LISTING = { model: 'claude-sonnet-5-5', lastRequest: { effort: 'high' } }
const GAPS = 'test-lead · TEST-STATUS: GAPS'
const GAPS_SHORT = 'test-lead · GAPS'

const B226_ROLE_ROWS: { width: number; left?: string; right?: string; step: string }[] = [
  { width: 62, left: GAPS, right: 'sonnet 5.5 · high', step: 'full status, full model (wider than the exact fit)' },
  { width: 61, left: GAPS, right: 'sonnet 5.5 · high', step: 'full status, full model (wider than the exact fit)' },
  { width: 58, left: GAPS, right: 'sonnet 5.5 · high', step: 'full status, full model (wider than the exact fit)' },
  { width: 57, left: GAPS, right: 'sonnet 5.5 · high', step: 'full status, full model (wider than the exact fit)' },
  { width: 49, left: GAPS, right: 'high', step: 'step 2: model dropped, status full' },
  { width: 48, left: GAPS, right: 'high', step: 'step 2: model dropped, status full' },
  { width: 36, left: GAPS_SHORT, right: 'high', step: 'step 3: status shortened to the text after the last ": "' },
  { width: 35, left: GAPS_SHORT, right: 'high', step: 'step 3: status shortened to the text after the last ": "' },
  { width: 24, left: 'GAPS', right: 'high', step: 'step 4: type dropped' },
  { width: 23, left: 'GAPS', right: 'high', step: 'step 4: type dropped' },
  { width: 17, left: 'GAPS', right: 'high', step: 'step 4 exact fit' },
  { width: 16, left: 'GAPS', step: 'step 5: the level drops (one short of step 4)' },
  { width: 11, left: 'GAPS', step: 'step 5 at the narrowest drawable card' },
  { width: 55, left: GAPS, right: 'sonnet 5.5 · high', step: 'start: full status, full model (exact fit)' },
  { width: 54, left: GAPS, right: 'sonnet · high', step: 'step 1: model to family (one short of the start)' },
  { width: 51, left: GAPS, right: 'sonnet · high', step: 'step 1 exact fit' },
  { width: 50, left: GAPS, right: 'high', step: 'step 2: model drops (one short of step 1)' },
  { width: 42, left: GAPS, right: 'high', step: 'step 2 exact fit' },
  { width: 41, left: GAPS_SHORT, right: 'high', step: 'step 3: status shortens to the text after the last ": " (one short of step 2)' },
  { width: 29, left: GAPS_SHORT, right: 'high', step: 'step 3 exact fit' },
  { width: 28, left: 'GAPS', right: 'high', step: 'step 4: type drops (one short of step 3)' },
]

B226_ROLE_ROWS.forEach(({ width, left, right, step }, at) => {
  const expected = border(width, left, right)

  test(`B-226 role card row ${at + 1}: test-lead "TEST-STATUS: GAPS", claude-sonnet-5-5, level high at ${width} columns (${step}) -> the bottom border is "${expected}"`, async ($, on) => {
    const h = harness($, on)

    await drawRole($, h, 'test-lead', 'TEST-STATUS: GAPS', GAPS_LISTING, width, (card, surface) => {
      expect(show(surface, 'bottom border', bottomOf(card))).toBe(show(surface, 'bottom border', expected))
    })
  })
})

// The same tiers with no model and no effort listed, for the role status alone, so
// that step 6 (the status drops) is reached on a card at least 11 wide. An
// architect whose hand-back began `STATUS: BLOCKED-AMBIGUOUS`: full text
// `architect · STATUS: BLOCKED-AMBIGUOUS` (37), step 3 `architect · BLOCKED-AMBIGUOUS`
// (29), step 4 `BLOCKED-AMBIGUOUS` (17); the left group alone fits when L <= inside - 4.
const AMBIGUOUS = 'architect · STATUS: BLOCKED-AMBIGUOUS'
const AMBIGUOUS_SHORT = 'architect · BLOCKED-AMBIGUOUS'

const B226_STATUS_ROWS: { width: number; left?: string; step: string }[] = [
  { width: 43, left: AMBIGUOUS, step: 'full text (exact fit)' },
  { width: 42, left: AMBIGUOUS_SHORT, step: 'step 3: text after the last ": " (one short)' },
  { width: 35, left: AMBIGUOUS_SHORT, step: 'step 3 exact fit' },
  { width: 34, left: 'BLOCKED-AMBIGUOUS', step: 'step 4: type drops (one short)' },
  { width: 23, left: 'BLOCKED-AMBIGUOUS', step: 'step 4 exact fit' },
  { width: 22, step: 'step 6: status drops, plain border (one short)' },
  { width: 11, step: 'step 6 at the narrowest drawable card' },
]

B226_STATUS_ROWS.forEach(({ width, left, step }, at) => {
  const expected = border(width, left)

  test(`B-226 role status row ${at + 1}: architect "STATUS: BLOCKED-AMBIGUOUS", no model, no effort at ${width} columns (${step}) -> the bottom border is "${expected}"`, async ($, on) => {
    const h = harness($, on)

    await drawRole($, h, 'architect', 'STATUS: BLOCKED-AMBIGUOUS', {}, width, (card, surface) => {
      expect(show(surface, 'bottom border', bottomOf(card))).toBe(show(surface, 'bottom border', expected))
    })
  })
})

// ---- B-226: the level labels ----
// Scenario Outline: the label is `X` for a level the agent ran with and `set X`,
// dimmed, for a level that was configured and never requested; one string, no
// shortened form, and the word "effort" never appears. No model is listed, so the
// right group is the level label alone: `high` beside the type at 32 and wider,
// `set high` beside the type at 36 and wider. An architect that
// has had no hand-back: left text `architect · running` (19), then `running` (7).
async function drawEffort($: any, h: any, listing: any, width: number, check: (card: any, surface: string) => void) {
  await start($)
  await spawn($, h, 'a-1')
  h.agents = [agentInfo('a-1', listing)]

  await drawn($, 'card-a-1', width, 1, check)
}

const RAN_HIGH = { lastRequest: { effort: 'high' } }
const SET_HIGH = { effort: 'high' }

const B226_EFFORT_ROWS: { says: string; listing: any; width: number; left?: string; right?: string; dim: boolean; step: string }[] = [
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 39, left: 'architect · running', right: 'high', dim: false, step: 'label, type kept (wider than the exact fit)' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 38, left: 'architect · running', right: 'high', dim: false, step: 'label, type kept (wider than the exact fit)' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 27, left: 'running', right: 'high', dim: false, step: 'type dropped, label kept' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 26, left: 'running', right: 'high', dim: false, step: 'type dropped, label kept' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 20, left: 'running', right: 'high', dim: false, step: 'label exact fit beside the type-less status' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 19, left: 'running', dim: false, step: 'label drops (one short)' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 43, left: 'architect · running', right: 'set high', dim: true, step: 'label, type kept (wider than the exact fit)' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 42, left: 'architect · running', right: 'set high', dim: true, step: 'label, type kept (wider than the exact fit)' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 31, left: 'running', right: 'set high', dim: true, step: 'type dropped, label kept' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 30, left: 'running', right: 'set high', dim: true, step: 'type dropped, label kept' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 24, left: 'running', right: 'set high', dim: true, step: 'label exact fit beside the type-less status' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 23, left: 'running', dim: true, step: 'label drops (one short)' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 32, left: 'architect · running', right: 'high', dim: false, step: 'type kept, exact fit' },
  { says: 'lastRequest "high"', listing: RAN_HIGH, width: 31, left: 'running', right: 'high', dim: false, step: 'type drops (one short)' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 36, left: 'architect · running', right: 'set high', dim: true, step: 'type kept, exact fit' },
  { says: 'effort "high", no lastRequest', listing: SET_HIGH, width: 35, left: 'running', right: 'set high', dim: true, step: 'type drops (one short)' },
]

B226_EFFORT_ROWS.forEach(({ says, listing, width, left, right, dim, step }, at) => {
  const expected = border(width, left, right)

  test(`B-226 effort label row ${at + 1}: ${says} at ${width} columns (${step}) -> the bottom border is "${expected}"${right === undefined ? '' : dim ? ', the label dimmed' : ', the label not dimmed'}`, async ($, on) => {
    const h = harness($, on)

    await drawEffort($, h, listing, width, (card, surface) => {
      expect(show(surface, 'bottom border', bottomOf(card))).toBe(show(surface, 'bottom border', expected))
      if (right !== undefined) {
        expect(show(surface, `"${right}" dimmed states`, dimmedStates(card, right))).toBe(show(surface, `"${right}" dimmed states`, [dim]))
      }
    })
  })
})

// ---- B-226: the message wrap ----
// Scenario Outline: line 1 is `▶ ` (or `◀ `) + the text, broken at the last space at
// or before the cell count (the space is dropped); with no usable space it is
// broken at the cell count. Line 2 is two spaces + the rest, fitted to the cell
// count with `…` when cut, and blank when line 1 holds the whole message.
// An architect card of 30 columns: the cell count is 26. Card lines: 0 top border,
// 1 description, 2 message line 1, 3 message line 2, 4 bottom border.
const WRAP_WIDTH = 30

const B226_WRAP_ROWS: { dir: 'down' | 'up'; says: string; text: string; line1: string; line2: string }[] = [
  {
    dir: 'down',
    says: 'whole message is exactly the cell count (26)',
    text: 'aaaa bbbb cccc dddd eeee',
    line1: '▶ aaaa bbbb cccc dddd eeee',
    line2: '',
  },
  {
    dir: 'down',
    says: 'one past the cell count, last space at index 21: space break',
    text: 'aaaa bbbb cccc dddd eeeee',
    line1: '▶ aaaa bbbb cccc dddd',
    line2: '  eeeee',
  },
  {
    dir: 'down',
    says: 'space exactly at the cell count (index 26): the break lands there',
    text: 'aaaa bbbb cccc dddd eeee ffff',
    line1: '▶ aaaa bbbb cccc dddd eeee',
    line2: '  ffff',
  },
  {
    dir: 'down',
    says: 'first space one past the cell count (index 27): the break is the space before it',
    text: 'aaaa bbbb cccc dddd eeeee ffff',
    line1: '▶ aaaa bbbb cccc dddd',
    line2: '  eeeee ffff',
  },
  {
    dir: 'down',
    says: 'a single word one past the cell count, no usable space: hard break',
    text: 'abcdefghijklmnopqrstuvwxy',
    line1: '▶ abcdefghijklmnopqrstuvwx',
    line2: '  y',
  },
  {
    dir: 'down',
    says: 'a single word of 30, no usable space: hard break',
    text: 'abcdefghijklmnopqrstuvwxyz0123',
    line1: '▶ abcdefghijklmnopqrstuvwx',
    line2: '  yz0123',
  },
  {
    dir: 'down',
    says: 'rest of 24 after a space break fits line 2 (cell count 26 less 2)',
    text: `aaaa bbbb cccc dddd ${'x'.repeat(24)}`,
    line1: '▶ aaaa bbbb cccc dddd',
    line2: `  ${'x'.repeat(24)}`,
  },
  {
    dir: 'down',
    says: 'rest of 25 after a space break is cut with …',
    text: `aaaa bbbb cccc dddd ${'x'.repeat(25)}`,
    line1: '▶ aaaa bbbb cccc dddd',
    line2: `  ${'x'.repeat(23)}…`,
  },
  {
    dir: 'down',
    says: 'rest of 30 after a space break is cut with …',
    text: `aaaa bbbb cccc dddd ${'x'.repeat(30)}`,
    line1: '▶ aaaa bbbb cccc dddd',
    line2: `  ${'x'.repeat(23)}…`,
  },
  {
    dir: 'down',
    says: 'a single word of 60: hard break, then line 2 cut with …',
    text: 'x'.repeat(60),
    line1: `▶ ${'x'.repeat(24)}`,
    line2: `  ${'x'.repeat(23)}…`,
  },
  {
    dir: 'up',
    says: 'a report (◀) one past the cell count: space break',
    text: 'aaaa bbbb cccc dddd eeeee',
    line1: '◀ aaaa bbbb cccc dddd',
    line2: '  eeeee',
  },
]

B226_WRAP_ROWS.forEach(({ dir, says, text, line1, line2 }, at) => {
  test(`B-226 message wrap row ${at + 1}: ${dir === 'down' ? '▶' : '◀'} "${text}" at ${WRAP_WIDTH} columns (${says}) -> line 1 "${line1}", line 2 "${line2}"`, async ($, on) => {
    const h = harness($, on)
    await start($)

    if (dir === 'down') {
      await spawn($, h, 'a-1', { prompt: text })
    } else {
      await spawn($, h, 'a-1')
      await report($, 'a-1', 'completed', text)
    }

    await drawn($, 'card-a-1', WRAP_WIDTH, 1, (card, surface) => {
      const lines = linesOf(card)
      expect(show(surface, 'card line count', lines.length)).toBe(show(surface, 'card line count', 5))
      expect(show(surface, 'message line 1', lines[2])).toBe(show(surface, 'message line 1', cardLine(line1, WRAP_WIDTH)))
      expect(show(surface, 'message line 2', lines[3])).toBe(show(surface, 'message line 2', cardLine(line2, WRAP_WIDTH)))
    })
  })
})

// ---- B-226: the worktree title tiers ----
// Scenario Outline: the top border of a worktree card, ` · <ref>`, then
// ` · <8+ chars>…`, then ` · worktree` when no ref is known, then nothing; each
// tier keeps at least one `═` on each side of the title. A worktree card's dashes
// are `═`. The card is an unnamed coder (the title is `coder`) whose cwd is in a
// linked worktree; the session runs in the main checkout.
function worktreeHarness($: any, on: any, ref: string | null) {
  const h = baseHarness($, on)
  mock.clock(on, { now: T })
  h.agents = [] as any[]

  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.usage', () => ({ deny: 'usage unavailable' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo/app' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', (_: any, e: any) => ({ agentId: e.name ?? 'bg-1', model: 'claude-sonnet-5-5' }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('classic.CwdChanged', () => ({}))
  on('vcs.list', () => [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ])
  on('vcs.detect', (_: any, e: any) =>
    e.path.startsWith('/repo-wt')
      ? { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: ref, defaultBranch: 'main', remote: null }
      : { vcs: 'git', root: '/repo', mainRoot: null, revision: '00000001111111', branch: 'main', defaultBranch: 'main', remote: null })

  return h
}

async function drawWorktree($: any, h: any, width: number, check: (card: any, surface: string) => void) {
  h.agents = [
    agentInfo('wt-1', {
      type: 'coder',
      description: 'implement slice',
      cwd: '/repo-wt/src',
      startTime: T,
      model: 'claude-sonnet-5-5',
      lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' },
    }),
  ]
  await start($)

  await drawn($, 'card-wt-1', width, 1, check)
}

// `═` runs on both sides of the title `coder`, with the optional ` · <text>` after it.
function parseTop(top: string): { left: number; right: number; shown: string | undefined } | undefined {
  const match = /^╭(═+) coder(?: · (.+?))? (═+)╮$/.exec(top)

  return match ? { left: match[1]!.length, right: match[3]!.length, shown: match[2] } : undefined
}

const LONG_REF = 'feat/very-long-branch'

const B226_WORKTREE_ROWS: {
  ref: string | null
  width: number
  tier: 'ref' | 'cut' | 'worktree' | 'none'
  step: string
}[] = [
  { ref: 'feat/x', width: 20, tier: 'ref', step: 'full ref, exact fit (one dash each side)' },
  { ref: 'feat/x', width: 19, tier: 'none', step: 'a 6-character ref cannot be cut to 8+: nothing' },
  { ref: LONG_REF, width: 35, tier: 'ref', step: 'full ref, exact fit' },
  { ref: LONG_REF, width: 34, tier: 'cut', step: 'ref cut with … (one short)' },
  { ref: LONG_REF, width: 23, tier: 'cut', step: 'cut tier exact fit: 8 characters and …' },
  { ref: LONG_REF, width: 22, tier: 'none', step: 'no room for 8 characters and …: nothing' },
  { ref: null, width: 22, tier: 'worktree', step: 'no ref known: " · worktree" exact fit' },
  { ref: null, width: 21, tier: 'none', step: 'no ref known: nothing (one short)' },
]

B226_WORKTREE_ROWS.forEach(({ ref, width, tier, step }, at) => {
  const names = { ref: `" · ${ref}"`, cut: `" · <8+ chars of ${ref}>…"`, worktree: '" · worktree"', none: 'only the title' }[tier]

  test(`B-226 worktree title row ${at + 1}: ${ref === null ? 'no ref known' : `ref "${ref}"`} at ${width} columns (${step}) -> the top border is ${width} wide with ═ dashes and shows ${names}, dimmed`, async ($, on) => {
    const h = worktreeHarness($, on, ref)

    await drawWorktree($, h, width, (card, surface) => {
      const top = linesOf(card)[0] ?? ''
      expect(show(surface, 'top border width', top.length)).toBe(show(surface, 'top border width', width))
      expect(show(surface, 'top border has a ─ dash', top.includes('─'))).toBe(show(surface, 'top border has a ─ dash', false))

      if (tier === 'none') {
        const space = width - 2 - 'coder'.length - 2
        const left = Math.floor(space / 2)
        expect(show(surface, 'top border', top)).toBe(show(surface, 'top border', `╭${'═'.repeat(left)} coder ${'═'.repeat(space - left)}╮`))
        expect(show(surface, 'ref or worktree text drawn', textOf(card).includes('worktree') || (ref !== null && textOf(card).includes(ref.slice(0, 8))))).toBe(show(surface, 'ref or worktree text drawn', false))

        return
      }

      const parts = parseTop(top)
      expect(show(surface, 'top border parts', parts === undefined ? top : 'title with ═ runs')).toBe(show(surface, 'top border parts', 'title with ═ runs'))
      const shown = parts?.shown

      if (tier === 'ref') expect(show(surface, 'ref shown', shown)).toBe(show(surface, 'ref shown', ref))
      if (tier === 'worktree') expect(show(surface, 'ref shown', shown)).toBe(show(surface, 'ref shown', 'worktree'))
      if (tier === 'cut') {
        const kept = shown?.endsWith('…') ? shown.slice(0, -1) : undefined
        expect(show(surface, 'cut ref ends with …', kept !== undefined)).toBe(show(surface, 'cut ref ends with …', true))
        expect(show(surface, 'cut ref is a prefix of the ref of 8+ characters', kept !== undefined && kept.length >= 8 && ref !== null && ref.startsWith(kept))).toBe(
          show(surface, 'cut ref is a prefix of the ref of 8+ characters', true),
        )
      }

      expect(show(surface, 'dashes left of the title', parts?.left ?? 0)).toBe(show(surface, 'dashes left of the title', Math.max(1, parts?.left ?? 0)))
      expect(show(surface, 'dashes right of the title', parts?.right ?? 0)).toBe(show(surface, 'dashes right of the title', Math.max(1, parts?.right ?? 0)))
      const text = shown === undefined ? '' : shown.replace(/…$/, '')
      expect(show(surface, 'shown text dimmed states', dimmedStates(card, text))).toBe(show(surface, 'shown text dimmed states', [true]))
    })
  })
})

// The bottom border of a worktree card: its dashes are `═` too.
test('B-226 worktree bottom border: unnamed coder with model and level at 48 columns -> the bottom border is the full border with ═ dashes', async ($, on) => {
  const h = worktreeHarness($, on, 'feat/x')
  const expected = border(48, 'coder · running', 'sonnet 5.5 · high', '═')

  await drawWorktree($, h, 48, (card, surface) => {
    expect(show(surface, 'bottom border', bottomOf(card))).toBe(show(surface, 'bottom border', expected))
  })
})
