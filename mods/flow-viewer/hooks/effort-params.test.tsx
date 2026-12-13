// Input-space tests for the flow-viewer effort label on a card's bottom border:
// B-176 (only known levels and whole-number budgets count as effort, read from
// the Boss's agent file), B-178 (the label shortens by whole words as the card
// narrows) and B-179 (a label that cannot fit whole is left out, never cut).
// The tests run against the implemented effort feature and are expected to pass.
//
// The harness and helpers come from hooks/harness.ts. This file imports nothing
// of the effort feature: it drives the real pane through `register` (the kit
// loads the plugin from its manifest), with doubles beneath it that stand for the
// engine.
//   - B-176: the session runs as agent "boss", `.claude/agents/boss.md` carries an
//     `effort:` line, no turn has run, and the Boss card (key "root-agent") is
//     drawn at 40 columns.
//   - B-178 / B-179: agent "a-1" is spawned and `agent.list` lists it with an
//     `effort` (configured level) and/or `lastRequest: { effort }` (the level of
//     its last request). Its card (key "card-a-1") is a child of the Boss card, so
//     its width is the pane's bodyColumns minus the 3-column gutter: a card of
//     width W is drawn with paneProps(W + 3).
//
// Layout rule (the contract's): a label tier fits when its length <= inside - 4,
// i.e. card width >= length + 6 (inside = width - 2). Tiers, longest first:
// 'effort R' then 'R' for a level the agent ran with; 'effort set C' then 'set C'
// for a configured-only level. Bottom border with a label:
// '╰' + '─' x (inside - length - 3) + ' ' + label + ' ─╯'; without one:
// '╰' + '─' x inside + '╯'. The width is always the card's width.
//
// Row labels: every Examples row is its own test, named `B-nn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'

const AGENT_FILE_AT = '/repo/.claude/agents'
const GUTTER = 3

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

// The bottom border the layout rule gives a card of `width` columns for `label`
// (undefined: no label fits or none is wanted).
const borderOf = (width: number, label?: string) => {
  const inside = width - 2

  return label === undefined ? `╰${'─'.repeat(inside)}╯` : `╰${'─'.repeat(inside - label.length - 3)} ${label} ─╯`
}

// ---- B-176 ----
// Scenario Outline: Only known levels and whole-number budgets count as effort
// The Boss card is drawn at 40 columns: wide enough for every label below.
const BOSS_COLUMNS = 40
const agentFile = (raw: string) => `---\nname: boss\neffort: ${raw}\n---\nYou are boss.\n`

const B176_ROWS: { raw: string; label?: string }[] = [
  { raw: 'low', label: 'effort set low' },
  { raw: '"max"', label: 'effort set max' },
  { raw: "'xhigh'", label: 'effort set xhigh' },
  { raw: '2048', label: 'effort set 2048' },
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
      const border = bottomOf(findKey(tree, 'root-agent'))
      expect(show(surface, 'Boss card bottom border', border)).toBe(show(surface, 'Boss card bottom border', borderOf(BOSS_COLUMNS, label)))
      if (label === undefined) expect(show(surface, 'Boss card border names effort', border.includes('effort'))).toBe(show(surface, 'Boss card border names effort', false))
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

  await eachSurface($, (tree, surface) => check(bottomOf(findKey(tree, 'card-a-1')), surface), paneProps(width + GUTTER))
}

// ---- B-178 ----
// Scenario Outline: The label shortens by whole words as the card narrows
const CONFIGURED_AND_RAN = { effort: 'xhigh', lastRequest: { effort: 'high' } }
const RAN_ONLY = (level: string) => ({ lastRequest: { effort: level } })
const CONFIGURED_ONLY = { effort: 'high' }

const B178_ROWS: { listing: any; says: string; width: number; tail: string }[] = [
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 37, tail: ' effort high ─╯' },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 17, tail: ' effort high ─╯' },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 16, tail: ' high ─╯' },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 15, tail: ' high ─╯' },
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 11, tail: ' high ─╯' },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 18, tail: ' effort xhigh ─╯' },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 17, tail: ' xhigh ─╯' },
  { listing: RAN_ONLY('xhigh'), says: '"lastRequest" "xhigh"', width: 11, tail: ' xhigh ─╯' },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 19, tail: ' effort medium ─╯' },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 18, tail: ' medium ─╯' },
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 12, tail: ' medium ─╯' },
  // The contract's tail for this row is corrected: the whole border is a plain
  // width-11 border, "╰" + 9 "─" + "╯".
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 11, tail: borderOf(11) },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 16, tail: ' effort low ─╯' },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 15, tail: ' low ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 21, tail: ' effort set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 20, tail: ' set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 14, tail: ' set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 13, tail: '───────────╯' },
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
// puts around the 'set medium' (length 10, needs width >= 16) and 'effort set
// medium' (length 17, needs width >= 23) tiers: one step short, and exactly fits.
const B179_ROWS: { width: number; label?: string }[] = [
  { width: 11 },
  { width: 15 },
  { width: 16, label: 'set medium' },
  { width: 22, label: 'set medium' },
  { width: 23, label: 'effort set medium' },
]

B179_ROWS.forEach(({ width, label }, at) => {
  test(`B-179 row ${at + 1}: "effort" "medium", no "lastRequest", at ${width} columns -> ${label === undefined ? 'no label, the border is plain' : `the label is "${label}"`}`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, { effort: 'medium' }, width, (border, surface) => {
      expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', borderOf(width, label)))
    })
  })
})
