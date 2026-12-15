// Input-space tests for the flow-viewer level label on a card's bottom border:
// B-176 (only known levels and whole-number budgets count as effort, read from
// the Boss's agent file), B-178 (the label drops whole as the card narrows) and
// B-179 (a label that cannot fit whole is left out, never cut).
// Written against the card layout of the card-layout-groups design: the level
// label sits in the bottom border's right group, after the left group (the type
// and the status).
//
// The harness and helpers come from hooks/harness.ts. This file imports nothing
// of the effort feature: it drives the real pane through `register` (the kit
// loads the plugin from its manifest), with doubles beneath it that stand for the
// engine.
//   - B-176: the session runs as agent "boss", `.claude/agents/boss.md` carries an
//     `effort:` line, no turn has run, and the Boss card (key "root-agent") is
//     drawn at 40 columns. Its bottom border is the card's second row.
//   - B-178 / B-179: agent "a-1" (type "architect", listed as running) is spawned
//     and `agent.list` lists it with an `effort` (configured level) and/or
//     `lastRequest: { effort }` (the level of its last request). Its card (key
//     "card-a-1") is a child of the Boss card, so its width is the pane's
//     bodyColumns minus the LANE-column gutter: a card of width W is drawn with
//     paneProps(W + LANE).
//
// Layout rule (the design's): the bottom border is '╰─ L ─…─ R ─╯' with L the left
// group and R the right group; both groups fit when inside >= L + R + 7 (inside =
// width - 2), the left group alone when L <= inside - 4. The left group is
// 'architect · running'; the right group is the level label, one string: 'R' for a
// level the agent ran with, 'set C' for a configured-only level. The word "effort"
// never appears and there is no shortened label. The drop order, until it fits:
// the model, the role status text (role cards only), the type (L = 'running'), the
// level, the status drops (a plain border '╰' + '─' x inside + '╯'). The status
// outranks the level, so a narrow card shows 'running' and not its level label. The
// width is always the card's width.
//
// Row labels: every Examples row is its own test, named `B-nn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const AGENT_FILE_AT = '/repo/.claude/agents'

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own.
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model' } as any
  h.files = {} as Record<string, string>
  h.root = '/repo'
  h.cwd = '/repo'

  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))

  on('session.root', () => ({ value: h.root }))
  on('session.cwd', () => ({ value: h.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })

  return h
}

// An $.agent.list() entry with every field AgentInfo requires, plus the
// listing's `effort` and `lastRequest` fields the rows set.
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

// The last line of a card's text: its bottom border.
const bottomOf = (node: any): string => {
  const lines = textOf(node).split('\n')

  return lines[lines.length - 1] ?? ''
}

// The bottom border the layout rule gives a card of `width` columns for a left
// group and an optional right group (no left group: a plain border).
const borderOf = (width: number, left?: string, right?: string) => {
  const inside = width - 2

  if (left === undefined) return `╰${'─'.repeat(inside)}╯`
  if (right === undefined) return `╰─ ${left} ${'─'.repeat(inside - left.length - 3)}╯`

  return `╰─ ${left} ${'─'.repeat(inside - left.length - right.length - 6)} ${right} ─╯`
}

// ---- B-176 ----
// Scenario Outline: Only known levels and whole-number budgets count as effort
// The Boss card is drawn at 40 columns: wide enough for every label below beside
// its left group 'boss · idle' (no turn has run, the agent type is "boss"). The
// Boss card has no status row: its rows are the top border, the bottom border and
// an optional message row, so the bottom border is the second line.
const BOSS_COLUMNS = 40
const BOSS_LEFT = 'boss · idle'
const bossBottomOf = (node: any): string => textOf(node).split('\n')[1] ?? ''
const agentFile = (raw: string) => `---\nname: boss\neffort: ${raw}\n---\nYou are boss.\n`

const B176_ROWS: { raw: string; label?: string }[] = [
  { raw: 'low', label: 'set low' },
  { raw: '"max"', label: 'set max' },
  { raw: "'xhigh'", label: 'set xhigh' },
  { raw: '2048', label: 'set 2048' },
  { raw: 'turbo' },
  { raw: 'High' },
  { raw: '0' },
  { raw: '-5' },
]

B176_ROWS.forEach(({ raw, label }, at) => {
  test(`B-176 row ${at + 1}: "effort: ${raw}" -> the Boss card's label is ${label === undefined ? '(none)' : `"${label}"`}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    h.files[`${AGENT_FILE_AT}/boss.md`] = agentFile(raw)
    await start($)

    await eachSurface($, (tree, surface) => {
      const border = bossBottomOf(findKey(tree, 'root-agent'))
      expect(show(surface, 'Boss card bottom border', border)).toBe(show(surface, 'Boss card bottom border', borderOf(BOSS_COLUMNS, BOSS_LEFT, label)))
      expect(show(surface, 'Boss card border names effort', border.includes('effort'))).toBe(show(surface, 'Boss card border names effort', false))
    }, paneProps(BOSS_COLUMNS))
  })
})

// ---- B-178 and B-179: the card "a-1" at a given width ----

// Spawns "a-1", lists it with `listing`, draws the pane so the card is `width`
// columns wide, and hands each surface's bottom border to `check`.
async function drawCard($: any, h: any, listing: any, width: number, check: (border: string, surface: string) => void) {
  await start($)
  h.spawnAnswer = { model: 'test-model', agentId: 'a-1' }
  await $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect' })
  h.agents = [agentInfo('a-1', listing)]

  await eachSurface($, (tree, surface) => check(bottomOf(findKey(tree, 'card-a-1')), surface), paneProps(width + LANE))
}

// ---- B-178 ----
// Scenario Outline: The label drops whole as the card narrows
const CONFIGURED_AND_RAN = { effort: 'xhigh', lastRequest: { effort: 'high' } }
const RAN_ONLY = (level: string) => ({ lastRequest: { effort: level } })
const CONFIGURED_ONLY = { effort: 'high' }

const B178_ROWS: { listing: any; says: string; width: number; tail: string }[] = [
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 37, tail: borderOf(37, 'architect · running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 17, tail: borderOf(17, 'running') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 16, tail: borderOf(16, 'running') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 15, tail: borderOf(15, 'running') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 11, tail: borderOf(11) },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 18, tail: borderOf(18, 'running') },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 17, tail: borderOf(17, 'running') },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 11, tail: borderOf(11) },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 19, tail: borderOf(19, 'running') },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 18, tail: borderOf(18, 'running') },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 12, tail: borderOf(12) },
  // The contract's tail for this row is corrected: the whole border is a plain
  // width-11 border, "╰" + 9 "─" + "╯".
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 11, tail: borderOf(11) },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 16, tail: borderOf(16, 'running') },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 15, tail: borderOf(15, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 21, tail: borderOf(21, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 20, tail: borderOf(20, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 14, tail: borderOf(14, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 13, tail: borderOf(13, 'running') },
  // Boundaries of the drop order (rows 19 to 26): 'architect · running' with 'high'
  // needs width 32 (cp(L) + cp(R) + 9), so 'high' stays beside the type at 32 and
  // wider; with the type dropped, 'running' with 'high' needs width 20; below that
  // only 'running' is left (width 13 and up). There is no longer label to shorten
  // from: the level is 'high' or nothing.
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 39, tail: borderOf(39, 'architect · running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 38, tail: borderOf(38, 'architect · running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 27, tail: borderOf(27, 'running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 26, tail: borderOf(26, 'running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 20, tail: borderOf(20, 'running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 19, tail: borderOf(19, 'running') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 32, tail: borderOf(32, 'architect · running', 'high') },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 31, tail: borderOf(31, 'running', 'high') },
]

B178_ROWS.forEach(({ listing, says, width, tail }, at) => {
  test(`B-178 row ${at + 1}: ${says} at ${width} columns -> the bottom border is ${width} wide and ends with "${tail}"`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, listing, width, (border, surface) => {
      expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', width))
      expect(show(surface, 'bottom border ends with the tail', border.endsWith(tail) ? tail : border)).toBe(show(surface, 'bottom border ends with the tail', tail))
    })
  })
})

// ---- B-179 ----
// Scenario: A label that cannot fit whole is left out, never cut
// Row 1 is the contract's. The other rows are the boundaries the layout rule
// puts around the 'set medium' (length 10) label, now that the status outranks the
// level: beside 'running' (7) it needs width 26 (cp(L) + cp(R) + 9); beside
// 'architect · running' (19) it needs width 38. Rows 2 to 5 are the old widths 15,
// 16, 22 and 23, where no level label fits and the border holds the status alone;
// row 6 is one short of 26, rows 7 to 9 are 26, 32 and 33 beside 'running', and rows
// 10 to 13 are 44, 45, 38 beside the type and 37, one short of it, beside 'running'.
const B179_ROWS: { width: number; left?: string; right?: string }[] = [
  { width: 11 },
  { width: 15, left: 'running' },
  { width: 16, left: 'running' },
  { width: 22, left: 'running' },
  { width: 23, left: 'running' },
  { width: 25, left: 'running' },
  { width: 26, left: 'running', right: 'set medium' },
  { width: 32, left: 'running', right: 'set medium' },
  { width: 33, left: 'running', right: 'set medium' },
  { width: 44, left: 'architect · running', right: 'set medium' },
  { width: 45, left: 'architect · running', right: 'set medium' },
  { width: 38, left: 'architect · running', right: 'set medium' },
  { width: 37, left: 'running', right: 'set medium' },
]

B179_ROWS.forEach(({ width, left, right }, at) => {
  const says = left === undefined ? 'a plain border' : `the left group "${left}" and ${right === undefined ? 'no level label' : `the label "${right}"`}`
  test(`B-179 row ${at + 1}: "effort" "medium", no "lastRequest", at ${width} columns -> ${says}`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, { effort: 'medium' }, width, (border, surface) => {
      expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', borderOf(width, left, right)))
    })
  })
})
