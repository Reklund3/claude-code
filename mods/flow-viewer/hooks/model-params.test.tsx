// Input-space tests for the model label on a flow-viewer card's bottom border:
// B-197 (the name rule: which raw model names become which label), B-209 (the
// model drops before the effort shortens) and B-210 (the effort tiers are
// unchanged when a model is listed).
// Written against the card layout of the card-layout-groups design: the model
// label sits in the bottom border's right group, before the effort label
// ('sonnet 5.5 · effort high'), and the left group holds the type and the status.
//
// This file imports nothing of the mod (no ./model module; the runner rejects
// dynamic import()). It drives the real pane through `register`, with doubles
// beneath it that stand for the engine, as hooks/effort-params.test.tsx does.
// Agent "a-1" is spawned and `agent.list` lists it with a `model` and optionally
// an `effort` and `lastRequest: { effort }`. Its card (key "card-a-1") is a child
// of the Boss card, so a card of width W is drawn with paneProps(W + LANE).
//
// Layout rule (the design's): the bottom border is '╰─ L ─…─ R ─╯'; both groups fit
// when inside >= L + R + 7 (inside = card width - 2), the left group alone when
// L <= inside - 4. L is 'architect · running'; R is the model and the effort label
// joined by ' · ' ('sonnet 5.5 · effort high'), or either alone. The drop order,
// until it fits: the model goes from the full name to its family ('sonnet 5.5',
// 'sonnet'), then drops (R is the effort alone), then the type drops (L is
// 'running'), then the effort shortens ('effort high', 'high'), then drops, then
// the status drops (a plain border). A model never sits beside a shortened effort
// label, and a model with no effort label drops before the type does.
//
// Row labels: every Examples row is its own test, named `B-nn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'
import { LANE } from './packetRoutes'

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

// An $.agent.list() entry with every field AgentInfo requires, plus the
// listing's `model`, `effort` and `lastRequest` fields the rows set.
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
const plainBorder = (width: number) => borderOf(width)

const TYPE_LEFT = 'architect · running'

// Spawns "a-1", lists it with `listing`, draws the pane so the card is `width`
// columns wide, and hands each surface's bottom border to `check`.
async function drawCard($: any, h: any, listing: any, width: number, check: (border: string, surface: string) => void) {
  await start($)
  h.spawnAnswer = { model: 'test-model', agentId: 'a-1' }
  await $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect' })
  h.agents = [agentInfo('a-1', listing)]

  await eachSurface($, (tree, surface) => check(bottomOf(findKey(tree, 'card-a-1')), surface), paneProps(width + LANE))
}

// ---- B-197 ----
// Scenario Outline: The name rule
// "(none)" = no model label: the border holds the left group alone. "The model
// label is X" = the bottom border is exactly 40 columns, 'architect · running' on
// the left and X alone on the right (inside 38 holds both groups for any X up to
// 12 columns).
const NAME_WIDTH = 40
const NONE = '(none)'

const B197_ROWS: { raw: string; shown: string; label: string }[] = [
  { raw: 'claude-haiku-5-5', shown: 'claude-haiku-5-5', label: 'haiku 5.5' },
  { raw: 'claude-sonnet-4-5-20250929', shown: 'claude-sonnet-4-5-20250929', label: 'sonnet 4.5' },
  { raw: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0', shown: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0', label: 'sonnet 4.5' },
  { raw: 'claude-sonnet-4-5@20250929', shown: 'claude-sonnet-4-5@20250929', label: 'sonnet 4.5' },
  { raw: 'claude-opus-4-6[1m]', shown: 'claude-opus-4-6[1m]', label: 'opus 4.6' },
  { raw: 'claude-3-5-sonnet-20241022', shown: 'claude-3-5-sonnet-20241022', label: 'sonnet 3.5' },
  { raw: 'claude-3-opus-20240229', shown: 'claude-3-opus-20240229', label: 'opus 3' },
  { raw: 'haiku', shown: 'haiku', label: 'haiku' },
  { raw: 'test-model', shown: 'test-model', label: 'test-model' },
  { raw: '', shown: '(empty)', label: NONE },
  { raw: 'Résumé-model', shown: 'Résumé-model', label: NONE },
  { raw: 'a'.repeat(65), shown: "'a' x 65", label: NONE },
]

B197_ROWS.forEach(({ raw, shown, label }, at) => {
  test(`B-197 row ${at + 1}: model "${shown}" and no effort at ${NAME_WIDTH} columns -> the card's model label is ${label === NONE ? NONE : `"${label}"`}`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, { model: raw }, NAME_WIDTH, (border, surface) => {
      expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', NAME_WIDTH))
      const expected = label === NONE ? borderOf(NAME_WIDTH, TYPE_LEFT) : borderOf(NAME_WIDTH, TYPE_LEFT, label)
      expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', expected))
    })
  })
})

// ---- B-209 ----
// Scenario Outline: The model drops before the effort shortens
// Each row names the left and the right group of the whole border (no left group:
// a plain border; no right group: the left group alone). With 'architect ·
// running' (19) on the left, 'sonnet 5.5 · effort high' (24) needs width 52,
// 'sonnet · effort high' width 48, 'effort high' width 39; with the type dropped
// 'effort high' needs width 27, 'high' width 20, and 'running' alone width 13.
const SONNET = 'claude-sonnet-5-5'
const HIGH_RAN = { model: SONNET, lastRequest: { effort: 'high' } }
const HIGH_SET = { model: SONNET, effort: 'high' }
const NO_EFFORT = { model: SONNET }

const B209_ROWS: { listing: any; says: string; width: number; left?: string; right?: string }[] = [
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 52, left: TYPE_LEFT, right: 'sonnet 5.5 · effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 51, left: TYPE_LEFT, right: 'sonnet · effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 48, left: TYPE_LEFT, right: 'sonnet · effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 47, left: TYPE_LEFT, right: 'effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 39, left: TYPE_LEFT, right: 'effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 38, left: 'running', right: 'effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 27, left: 'running', right: 'effort high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 26, left: 'running', right: 'high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 20, left: 'running', right: 'high' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 19, left: 'running' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 13, left: 'running' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 12 },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 56, left: TYPE_LEFT, right: 'sonnet 5.5 · effort set high' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 55, left: TYPE_LEFT, right: 'sonnet · effort set high' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 51, left: TYPE_LEFT, right: 'effort set high' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 42, left: 'running', right: 'effort set high' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 30, left: 'running', right: 'set high' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 23, left: 'running' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 38, left: TYPE_LEFT, right: 'sonnet 5.5' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 37, left: TYPE_LEFT, right: 'sonnet' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 34, left: TYPE_LEFT, right: 'sonnet' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 33, left: TYPE_LEFT },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 25, left: TYPE_LEFT },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 24, left: 'running' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 13, left: 'running' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 12 },
  { listing: { model: 'claude-haiku-5-5' }, says: 'haiku-5-5, no effort', width: 37, left: TYPE_LEFT, right: 'haiku 5.5' },
  { listing: { model: 'claude-haiku-5-5' }, says: 'haiku-5-5, no effort', width: 36, left: TYPE_LEFT, right: 'haiku' },
  { listing: { model: 'claude-haiku-5-5' }, says: 'haiku-5-5, no effort', width: 33, left: TYPE_LEFT, right: 'haiku' },
  { listing: { model: 'claude-haiku-5-5' }, says: 'haiku-5-5, no effort', width: 32, left: TYPE_LEFT },
  { listing: { model: 'test-model' }, says: 'test-model, no effort', width: 38, left: TYPE_LEFT, right: 'test-model' },
  { listing: { model: 'test-model' }, says: 'test-model, no effort', width: 37, left: TYPE_LEFT },
]

B209_ROWS.forEach(({ listing, says, width, left, right }, at) => {
  const groups = left === undefined ? 'a plain border' : `left "${left}", ${right === undefined ? 'no right group' : `right "${right}"`}`
  test(`B-209 row ${at + 1}: ${says} at ${width} columns -> the bottom border is ${width} wide with ${groups}`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, listing, width, (border, surface) => {
      expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', width))
      expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', borderOf(width, left, right)))
    })
  })
})

// ---- B-210 ----
// Scenario: The effort tiers are unchanged when a model is listed
// Each row of B-178 (hooks/effort-params.test.tsx), with "model" "claude-sonnet-5-5"
// added to the listing. The last row is included as given (architect's ruling: an
// effort label exists though it does not fit, so the border is plain).
const CONFIGURED_AND_RAN = { effort: 'xhigh', lastRequest: { effort: 'high' } }
const RAN_ONLY = (level: string) => ({ lastRequest: { effort: level } })
const CONFIGURED_ONLY = { effort: 'high' }

const B210_ROWS: { listing: any; says: string; width: number; tail: string }[] = [
  { listing: CONFIGURED_AND_RAN, says: '"effort" "xhigh", "lastRequest" "high"', width: 37, tail: ' effort high ─╯' },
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
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 11, tail: borderOf(11) },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 16, tail: borderOf(16, 'running') },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 15, tail: borderOf(15, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 21, tail: borderOf(21, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 20, tail: borderOf(20, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 14, tail: borderOf(14, 'running') },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 13, tail: borderOf(13, 'running') },
]

B210_ROWS.forEach(({ listing, says, width, tail }, at) => {
  test(`B-210 row ${at + 1}: model "${SONNET}" with ${says} at ${width} columns -> the bottom border is ${width} wide and ends with "${tail}"`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, { ...listing, model: SONNET }, width, (border, surface) => {
      expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', width))
      expect(show(surface, 'bottom border ends with the tail', border.endsWith(tail) ? tail : border)).toBe(show(surface, 'bottom border ends with the tail', tail))
    })
  })
})

// Row 19 (negative): a model never sits beside a SHORTENED effort label.
// The model 'max' is a plain name (tier ['max'], length 3), effort 'high' was the
// last request, the card is 26 wide (inside 24). The model drops first, then the
// type, so the left group is 'running' (7); 'effort high' (11) would need inside
// >= 25, so the effort shortens to 'high' (4), which fits (needs inside >= 18). A
// model beside the shortened label would put 'max · high' (10) on the right, and
// 7 + 10 + 7 = 24 <= 24 fits at exactly this width (a border like
// '╰─ running ─ max · high ─╯'), so an implementation that placed the model next
// to the shortened label would show it here. The design says the model must not
// appear: the border is '╰─ running ' + 7 '─' + ' high ─╯' and contains no 'max'.
test('B-210 row 19: model "max" with "lastRequest" "high" at 26 columns -> the bottom border is 26 wide, holds "running" and "high" and no model', async ($, on) => {
  const h = harness($, on)

  await drawCard($, h, { model: 'max', lastRequest: { effort: 'high' } }, 26, (border, surface) => {
    expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', 26))
    expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', borderOf(26, 'running', 'high')))
    expect(show(surface, 'bottom border names the model', border.includes('max'))).toBe(show(surface, 'bottom border names the model', false))
  })
})
