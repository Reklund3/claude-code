// Input-space tests for the model label on a flow-viewer card's bottom border:
// B-197 (the name rule: which raw model names become which label), B-209 (the
// model drops before the effort shortens) and B-210 (the effort tiers are
// unchanged when a model is listed).
// Written before the implementation exists: the rows that expect a model label
// fail until the feature is built; rows whose expected border is the plain or the
// effort-only border may already pass.
//
// This file imports nothing of the mod (no ./model module; the runner rejects
// dynamic import()). It drives the real pane through `register`, with doubles
// beneath it that stand for the engine, as hooks/effort-params.test.tsx does.
// Agent "a-1" is spawned and `agent.list` lists it with a `model` and optionally
// an `effort` and `lastRequest: { effort }`. Its card (key "card-a-1") is a child
// of the Boss card, so a card of width W is drawn with paneProps(W + 3).
//
// Layout rule (the contract's): a tier fits when text.length <= (card width - 2)
// - 4. Model alone needs width >= modelLen + 6; model and effort label together
// need width >= modelLen + effortLen + 9. Model tiers: 'sonnet 5.5' then 'sonnet'.
// The model drops before the effort shortens. When an effort label exists, even
// one that does not fit, the model-alone tiers are never tried (the border is
// plain).
//
// Row labels: every Examples row is its own test, named `B-nn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'

const GUTTER = 3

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

// The plain border of a card `width` columns wide.
const plainBorder = (width: number) => `╰${'─'.repeat(width - 2)}╯`

// Spawns "a-1", lists it with `listing`, draws the pane so the card is `width`
// columns wide, and hands each surface's bottom border to `check`.
async function drawCard($: any, h: any, listing: any, width: number, check: (border: string, surface: string) => void) {
  await start($)
  h.spawnAnswer = { model: 'test-model', agentId: 'a-1' }
  await $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect' })
  h.agents = [agentInfo('a-1', listing)]

  await eachSurface($, (tree, surface) => check(bottomOf(findKey(tree, 'card-a-1')), surface), paneProps(width + GUTTER))
}

// ---- B-197 ----
// Scenario Outline: The name rule
// "(none)" = the plain width-40 border. "The model label is X" = the bottom border
// is exactly 40 columns and starts with "╰─ X ─".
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
      if (label === NONE) {
        expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', plainBorder(NAME_WIDTH)))
      } else {
        const head = `╰─ ${label} ─`
        expect(show(surface, 'bottom border starts with the model label', border.startsWith(head) ? head : border)).toBe(show(surface, 'bottom border starts with the model label', head))
      }
    })
  })
})

// ---- B-209 ----
// Scenario Outline: The model drops before the effort shortens
// Tails keep their leading space. Where head and tail overlap (the whole border),
// both are asserted on the same border string.
const SONNET = 'claude-sonnet-5-5'
const HIGH_RAN = { model: SONNET, lastRequest: { effort: 'high' } }
const HIGH_SET = { model: SONNET, effort: 'high' }
const NO_EFFORT = { model: SONNET }

const B209_ROWS: { listing: any; says: string; width: number; head: string; tail: string }[] = [
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 30, head: '╰─ sonnet 5.5 ─', tail: ' effort high ─╯' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 29, head: '╰─ sonnet ─', tail: ' effort high ─╯' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 26, head: '╰─ sonnet ─', tail: ' effort high ─╯' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 25, head: '╰──', tail: ' effort high ─╯' },
  { listing: HIGH_RAN, says: 'sonnet-5-5, effort high', width: 16, head: '╰──', tail: ' high ─╯' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 34, head: '╰─ sonnet 5.5 ─', tail: ' effort set high ─╯' },
  { listing: HIGH_SET, says: 'sonnet-5-5, set high, no request', width: 13, head: '╰──', tail: '───╯' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 16, head: '╰─ sonnet 5.5 ─╯', tail: '─╯' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 15, head: '╰─ sonnet ────╯', tail: '─╯' },
  { listing: NO_EFFORT, says: 'sonnet-5-5, no effort', width: 11, head: '╰──', tail: '───╯' },
  { listing: { model: 'claude-haiku-5-5' }, says: 'haiku-5-5, no effort', width: 11, head: '╰─ haiku ─╯', tail: '─╯' },
  { listing: { model: 'test-model' }, says: 'test-model, no effort', width: 15, head: '╰──', tail: '───╯' },
]

B209_ROWS.forEach(({ listing, says, width, head, tail }, at) => {
  test(`B-209 row ${at + 1}: ${says} at ${width} columns -> the bottom border is ${width} wide, starts with "${head}" and ends with "${tail}"`, async ($, on) => {
    const h = harness($, on)

    await drawCard($, h, listing, width, (border, surface) => {
      expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', width))
      expect(show(surface, 'bottom border starts with the head', border.startsWith(head) ? head : border)).toBe(show(surface, 'bottom border starts with the head', head))
      expect(show(surface, 'bottom border ends with the tail', border.endsWith(tail) ? tail : border)).toBe(show(surface, 'bottom border ends with the tail', tail))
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
  { listing: RAN_ONLY('medium'), says: '"lastRequest" "medium"', width: 11, tail: plainBorder(11) },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 16, tail: ' effort low ─╯' },
  { listing: RAN_ONLY('low'), says: '"lastRequest" "low"', width: 15, tail: ' low ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 21, tail: ' effort set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 20, tail: ' set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 14, tail: ' set high ─╯' },
  { listing: CONFIGURED_ONLY, says: '"effort" "high", no "lastRequest"', width: 13, tail: '───────────╯' },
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
// last request, the card is 16 wide. 'effort high' (11) needs width >= 17, so at
// 16 the effort tier shortens to 'high' (4), which fits (needs >= 10). A model of
// length 3 beside 'high' would need 3 + 4 + 9 = 16 <= 16, so an implementation
// that placed the model next to the shortened label would fit it at exactly this
// width (a border like '╰─ max ─ high ─╯'). The design says the model must not
// appear: the border is '╰' + 7 '─' + ' high ─╯' and contains no 'max'.
test('B-210 row 19: model "max" with "lastRequest" "high" at 16 columns -> the bottom border is 16 wide, starts with "╰──", ends with " high ─╯" and holds no model', async ($, on) => {
  const h = harness($, on)

  await drawCard($, h, { model: 'max', lastRequest: { effort: 'high' } }, 16, (border, surface) => {
    expect(show(surface, 'bottom border width', border.length)).toBe(show(surface, 'bottom border width', 16))
    expect(show(surface, 'bottom border', border)).toBe(show(surface, 'bottom border', `╰${'─'.repeat(7)} high ─╯`))
    expect(show(surface, 'bottom border names the model', border.includes('max'))).toBe(show(surface, 'bottom border names the model', false))
  })
})
