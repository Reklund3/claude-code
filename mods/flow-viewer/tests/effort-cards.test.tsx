// Tests for the effort label on the flow-viewer cards: B-163 to B-175, B-177 and
// B-180 to B-183 of the "Effort on the Flow Viewer cards" contract. Every card on
// the Pipeline flow pane (the Boss card and each agent card) shows its effort on
// the card's bottom border as one label: the configured level, dimmed, as "set C"
// before the card's first turn, and the turn value, "R", after. The word "effort"
// never appears on a card.
//
// These tests drive the real mod, which implements the effort label. The effort
// feature adds nothing to the engine's side, so they use the engine's own events
// and read the drawn pane:
//   - the listing (`$.agent.list()`) carries an agent's configured `effort` and
//     its `lastRequest.effort`;
//   - the Boss card's configured effort is the `effort:` line of boss.md, read
//     with `$.fs.read` (stubbed here), and only when the session runs as agent
//     "boss" (`session.info` answers agentType 'boss');
//   - the Boss card's turn value is the `effort` of a main-loop `turn.step`
//     (no `agentId`).
// This file imports nothing of the mod (not './effort': the pure helpers are
// tested in effort-units.test.tsx and effort-params.test.tsx). B-176, B-178 and
// B-179 belong to effort-params.test.tsx and are not repeated here.
//
// The kit's `$.turn.step(...)` stream has no `.result`, so `step` reads it to
// its end with a manual `next()` loop. A static import is the only kind the
// runner accepts.
//
// Reading the pane: a grid card or Boss card draws its border in its text, so
// its bottom border is the last line of its text; a label is "dimmed" when the
// text leaf that holds the label sits under a Text whose `dimColor` is true
// (the label's own, or the card's, as an expiring card dims whole).
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, eachSurface, elems, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

// At 40 columns an agent card is 38 wide (36 inside; depth 1 takes LANE = 2), the Boss card 40 wide (38 inside).
const PANE = paneProps(40)
const AGENT_WIDTH = 40 - LANE
const BOSS_WIDTH = 40

const BOSS_FILE = '/repo/.claude/agents/boss.md'
const bossFile = (...lines: string[]) => `---\nname: boss\ndescription: Orchestrator\n${lines.join('\n')}${lines.length ? '\n' : ''}---\nYou are the Boss.\n`

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h` records what the mod called and holds what the test lets the
// engine answer.
function harness($: any, on: any, agentType?: string) {
  const h = baseHarness($, on)
  if (agentType !== undefined) h.agentType = agentType
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  // The agent files the engine can read, keyed by path suffix; a path no suffix
  // matches is refused. Every fs.read path is recorded in `reads`.
  h.files = {} as Record<string, string>
  h.reads = [] as string[]
  h.stepCount = 0
  h.stepResult = undefined as any

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  // The model's end of a step: it answers the result the test set.
  on('turn.step', async function* () {
    return h.stepResult
  })
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    h.reads.push(e.path)
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })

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

// What the listing holds once the agent's loop has sent a request.
const ran = (effort: string | number) => ({ lastRequest: { at: T, model: 'test-model', effort } })

// The main loop (no parentAgentId) spawns `agentId`; the engine answers it.
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string) {
  return $.agent.report({ agentId, subagentType: 'architect', provider: PROVIDER, status, text })
}

// One model request: the stream is read to its end (the kit's own stream has no
// `.result`). A step with no `agentId` is the main loop's; `over` carries the
// step's `effort` and `agentId`.
async function step($: any, h: any, over: any = {}) {
  const index = h.stepCount
  h.stepCount += 1
  h.stepResult = { turnId: 't-1', index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  const stream = $.turn.step({ turnId: 't-1', index, model: 'test-model', messageCount: 1, ...over })
  for (;;) {
    const next = await stream.next()
    if (next.done) return next.value
  }
}

// ---- Reading the drawn tree ----

// A found node, or a readable failure naming what was not drawn.
function must(node: any, what: string): any {
  expect(`${what} drawn = ${node !== undefined}`).toBe(`${what} drawn = true`)

  return node
}

const cardOf = (tree: any, id: string) => must(findKey(tree, `card-${id}`), `the Box keyed "card-${id}"`)
const gutterOf = (tree: any, id: string) => must(findKey(tree, `gutter-${id}`), `the Box keyed "gutter-${id}"`)
const bossOf = (tree: any) => must(findKey(tree, 'root-agent'), 'the Box keyed "root-agent"')

const linesOf = (node: any): string[] => textOf(node).split('\n')
const bottomOf = (node: any): string => {
  const lines = linesOf(node)

  return lines[lines.length - 1] ?? ''
}

// The bottom border of a card `width` columns wide: `╰─ L ─…─╯` for a left group
// alone, `╰─ L ─…─ R ─╯` with a right group, at least one dash between them. The
// left group is `<type> · <status>`, or the status alone when the type drops; the
// Boss card with no agent type shows its status alone.
const bottomBorder = (width: number, left: string, right?: string) =>
  right === undefined
    ? `╰─ ${left} ${'─'.repeat(width - left.length - 5)}╯`
    : `╰─ ${left} ${'─'.repeat(width - left.length - right.length - 8)} ${right} ─╯`

function everyNode(node: any, out: any[] = []): any[] {
  if (node === null || typeof node !== 'object') return out
  out.push(node)
  for (const kid of elems(node)) everyNode(kid, out)

  return out
}
const colorsIn = (node: any): any[] => everyNode(node).map(n => n.props?.color).filter(c => c !== undefined)

// Whether the text leaves that hold the label text are dimmed: a leaf is dimmed
// when it or any element above it (inside `node`) has `dimColor` true.
function labelStyle(node: any, label: string): 'absent' | 'dimmed' | 'plain' | 'mixed' {
  const leaves: boolean[] = []
  const walk = (n: any, dim: boolean) => {
    if (typeof n === 'string') {
      if (n.includes(label)) leaves.push(dim)

      return
    }
    if (n === null || typeof n !== 'object') return
    const own = dim || n.props?.dimColor === true
    for (const kid of Array.isArray(n.children) ? n.children : []) walk(kid, own)
  }
  walk(node, false)
  if (leaves.length === 0) return 'absent'
  if (leaves.every(dim => dim)) return 'dimmed'

  return leaves.some(dim => dim) ? 'mixed' : 'plain'
}

// The line must end with `suffix` and must not hold the word "effort" (it never
// appears on a card); a failure shows the whole line.
function expectEnds(at: string, line: string, suffix: string) {
  expect(`${at} ${line.endsWith(suffix) ? suffix : line}`).toBe(`${at} ${suffix}`)
  expect(`${at} line has "effort" = ${line.includes('effort')}`).toBe(`${at} line has "effort" = false`)
}

function expectStyle(at: string, node: any, label: string, style: 'dimmed' | 'plain') {
  expect(`${at} "${label}" is ${labelStyle(node, label)}`).toBe(`${at} "${label}" is ${style}`)
}

// ---- Absence ----

// Scenario: A card with no known effort draws its bottom border unchanged  (B-163)
test('B-163 A card with no known effort draws its bottom border unchanged', async ($, on) => {
  // The session runs as no agent; no agent file has an "effort:" line (none is
  // readable); no main step has run. The Boss card shows its status at the
  // bottom-left, per flow-viewer-plan-2026-12-06.md:222.
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1')]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    // Without effort, the left group shows `architect · running`. The active
    // child makes the unnamed Boss show `working`.
    expect(`${at} ${bottomOf(cardOf(tree, 'a-1'))}`).toBe(`${at} ${bottomBorder(AGENT_WIDTH, 'architect · running')}`)
    expect(`${at} ${bottomOf(bossOf(tree))}`).toBe(`${at} ${bottomBorder(BOSS_WIDTH, 'working')}`)
    expect(`${at} pane text has "effort" = ${textOf(tree).includes('effort')}`).toBe(`${at} pane text has "effort" = false`)
  }, PANE)
})

// ---- Subagent cards ----

// Scenario: A subagent card shows the effort of its latest request  (B-164)
test('B-164 A subagent card shows the effort of its latest request', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', ran('high'))]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expectEnds(at, bottomOf(card), ' high ─╯')
    expectStyle(at, card, 'high', 'plain')
  }, PANE)
})

// Scenario: Before its first turn a subagent card shows its configured effort as set  (B-165)
test('B-165 Before its first turn a subagent card shows its configured effort as set', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { effort: 'high' })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expectEnds(at, bottomOf(card), ' set high ─╯')
    expectStyle(at, card, 'set high', 'dimmed')
  }, PANE)
})

// Scenario: Once a turn has run, a subagent card shows only the turn value  (B-166)
test('B-166 Once a turn has run, a subagent card shows only the turn value', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { effort: 'xhigh', ...ran('high') })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    const bottom = bottomOf(card)
    expectEnds(at, bottom, ' high ─╯')
    expect(`${at} bottom border has "set" = ${bottom.includes('set')}`).toBe(`${at} bottom border has "set" = false`)
    expect(`${at} bottom border has "xhigh" = ${bottom.includes('xhigh')}`).toBe(`${at} bottom border has "xhigh" = false`)
    expectStyle(at, card, 'high', 'plain')
  }, PANE)
})

// Scenario: The live listing wins over the stored snapshot  (B-167)
test('B-167 The live listing wins over the stored snapshot', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', ran('medium'))]
  await spawn($, h, 'a-1')
  // The mod rebuilds its cards from the listing: card "a-1" holds "medium".
  await start($)
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) while listed with medium`
    expectEnds(at, bottomOf(cardOf(tree, 'a-1')), ' medium ─╯')
  }, PANE)

  // The listing now says "high": the pane shows the listing.
  h.agents = [agentInfo('a-1', ran('high'))]
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) now listed with high`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
})

// Scenario: A finished agent keeps its last turn value after it leaves the listing  (B-168)
test('B-168 A finished agent keeps its last turn value after it leaves the listing', async ($, on) => {
  const h = harness($, on)
  mock.clock(on, { now: T })
  h.agents = [agentInfo('a-1', { effort: 'high', ...ran('high') })]
  await start($)
  await report($, 'a-1', 'completed', 'done')

  // The listing no longer holds "a-1"; no time has passed, so its card has not expired.
  h.agents = []
  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectEnds(at, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
})

// Scenario: A rebuild from the agent listing restores each card's effort  (B-169)
test('B-169 A rebuild from the agent listing restores each card\'s effort', async ($, on) => {
  // The mod's card state is empty: the listing alone builds the card at session start.
  const h = harness($, on)
  h.agents = [agentInfo('a-1', { effort: 'medium', ...ran('medium') })]
  await start($)
  // The listing no longer holds "a-1" when the pane is drawn: the value the
  // rebuild stored on the card is all there is.
  h.agents = []

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectEnds(at, bottomOf(cardOf(tree, 'a-1')), ' medium ─╯')
  }, PANE)
})

// Scenario: A subagent's model step does not change the Boss card  (B-170)
test('B-170 A subagent\'s model step does not change the Boss card', async ($, on) => {
  // The Boss card has a known configured effort, so that a change to it shows:
  // the step of loop "a-1" leaves it at "set xhigh".
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)
  h.agents = [agentInfo('a-1')]
  await spawn($, h, 'a-1')

  await step($, h, { agentId: 'a-1', effort: 'low' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const bottom = bottomOf(bossOf(tree))
    expect(`${at} Boss label has "low" = ${bottom.includes('low')}`).toBe(`${at} Boss label has "low" = false`)
    expectEnds(at, bottom, ' set xhigh ─╯')
  }, PANE)
})

// ---- Boss card ----

// Scenario: Before any main step the Boss card shows its configured effort as set  (B-171)
test('B-171 Before any main step the Boss card shows its configured effort as set', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const boss = bossOf(tree)
    expectEnds(at, bottomOf(boss), ' set xhigh ─╯')
    expectStyle(at, boss, 'set xhigh', 'dimmed')
  }, PANE)
})

// Scenario: A session that runs as no agent shows no configured effort on the Boss card  (B-172)
test('B-172 A session that runs as no agent shows no configured effort on the Boss card', async ($, on) => {
  // The session runs as no agent; boss.md has "effort: xhigh"; no main step has run.
  const h = harness($, on)
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const bottom = bottomOf(bossOf(tree))
    expect(`${at} ${bottom}`).toBe(`${at} ${bottomBorder(BOSS_WIDTH, 'idle')}`)
    expect(`${at} Boss border has "xhigh" = ${bottom.includes('xhigh')}`).toBe(`${at} Boss border has "xhigh" = false`)
    expect(`${at} Boss border has "set" = ${bottom.includes('set')}`).toBe(`${at} Boss border has "set" = false`)
  }, PANE)

  // The file was reachable: boss.md was read (for the Boss card's colour), so
  // the absence above is the rule's, not an unreadable fixture.
  expect(h.reads.filter((path: string) => path.endsWith('/boss.md')).length).toBeGreaterThan(0)
})

// Scenario: Once a main step has run, the Boss card shows only the level it requested  (B-173)
test('B-173 Once a main step has run, the Boss card shows only the level it requested', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)

  await step($, h, { effort: 'medium' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const boss = bossOf(tree)
    const bottom = bottomOf(boss)
    expectEnds(at, bottom, ' medium ─╯')
    expect(`${at} Boss border has "set" = ${bottom.includes('set')}`).toBe(`${at} Boss border has "set" = false`)
    expect(`${at} Boss border has "xhigh" = ${bottom.includes('xhigh')}`).toBe(`${at} Boss border has "xhigh" = false`)
    expectStyle(at, boss, 'medium', 'plain')
  }, PANE)
})

// Scenario: A main step without an effort leaves the last shown value  (B-174)
test('B-174 A main step without an effort leaves the last shown value', async ($, on) => {
  const h = harness($, on)
  await start($)

  await step($, h, { effort: 'high' })
  // The next main-loop step carries no effort.
  await step($, h)

  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface})`, bottomOf(bossOf(tree)), ' high ─╯')
  }, PANE)
})

// ---- Values ----

// Scenario: One agent file read gives both colour and effort  (B-175)
test('B-175 One agent file read gives both colour and effort', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('color: purple', 'effort: xhigh')
  await start($)

  // The pane is drawn three times.
  let tree: any
  for (let draw = 0; draw < 3; draw++) {
    const ui = await drawPane($, 'terminal', PANE)
    tree = await ui.drawn()
    await ui.unmount()
  }

  // The one file gave the colour and the effort.
  const boss = bossOf(tree)
  expect(colorsIn(boss)).toContain('purple_FOR_SUBAGENTS_ONLY')
  expectEnds('(terminal)', bottomOf(boss), ' set xhigh ─╯')

  // "boss.md" was read once in each directory searched, not once per draw.
  const perPath: Record<string, number> = {}
  for (const path of h.reads as string[]) {
    if (path.endsWith('/boss.md')) perPath[path] = (perPath[path] ?? 0) + 1
  }
  expect(Object.keys(perPath).length).toBeGreaterThan(0)
  expect(Object.entries(perPath).filter(([, count]) => count !== 1)).toEqual([])
})

// Scenario: A numeric budget that ran shows as a number  (B-177)
test('B-177 A numeric budget that ran shows as a number', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', ran(4096))]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface})`, bottomOf(cardOf(tree, 'a-1')), ' 4096 ─╯')
  }, PANE)
})

// ---- Layout ----

// Scenario: The label adds no row to a card  (B-180)
test('B-180 The label adds no row to a card', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', ran('high'))]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    // The label is on the card (else the row count below says nothing).
    expectEnds(at, bottomOf(card), ' high ─╯')
    expect(`${at} card lines = ${linesOf(card).length}`).toBe(`${at} card lines = 5`)
    expect(`${at} gutter lines = ${linesOf(gutterOf(tree, 'a-1')).length}`).toBe(`${at} gutter lines = 5`)
  }, PANE)
})

// The rows a bordered fallback card draws: its truncated Texts, in order.
const fallbackRows = (card: any): string[] =>
  elems(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end').map(textOf)

// Scenario: A fallback agent card puts effort at the end of its first row only when it fits whole  (B-181)
test('B-181 A fallback agent card puts effort at the end of its first row only when it fits whole', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', ...ran('high') })]
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })

  // Wide enough for the first row ("Résumé · architect · running", 28 characters)
  // and the segment (" · high", 7).
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) wide`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} text rows = ${rows.length}`).toBe(`${at} text rows = 3`)
    expectEnds(at, rows[0] ?? '', ' · high')
  }, paneProps(60))

  // Too narrow for the segment to fit whole: the first row has no level.
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) narrow`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} text rows = ${rows.length}`).toBe(`${at} text rows = 3`)
    expect(`${at} first row ends with " · high" = ${(rows[0] ?? '').endsWith(' · high')}`).toBe(`${at} first row ends with " · high" = false`)
    expect(`${at} first row has "high" = ${(rows[0] ?? '').includes('high')}`).toBe(`${at} first row has "high" = false`)
  }, paneProps(38))
})

// Scenario: The Boss card fallback shows effort between status and message  (B-182)
test('B-182 The Boss card fallback shows effort between status and message', async ($, on) => {
  // The Boss card shows the session's agent type as its name; a name with a
  // character outside the allowed set (Ω, as isCellText in card-layout.ts tests it) makes it a bordered Box, at a width where the
  // segment " · high" fits whole.
  const h = harness($, on, 'RésuméΩ')
  await start($)
  // A report from a top-level agent is the Boss card's message.
  await spawn($, h, 'a-1')
  await report($, 'a-1', 'completed', 'done text')
  await step($, h, { effort: 'high' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const boss = bossOf(tree)
    expect(`${at} borderStyle = ${boss.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    // The name, the status, " · high", then " · " and the message.
    const text = textOf(boss)
    const inOrder = /^RésuméΩ \S+ · high · done text/.test(text)
    expect(`${at} ${inOrder ? 'name, status, level, message' : text}`).toBe(`${at} name, status, level, message`)
  }, paneProps(60))
})

// ---- Expiry ----

// Scenario: An expiring card's label dims with the card  (B-183)
test('B-183 An expiring card\'s label dims with the card', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  h.agents = [agentInfo('a-1', ran('high'))]
  await start($)
  await report($, 'a-1', 'completed', 'done')
  h.agents = []

  // The card finished at T and lives 10 s; its last 2 s blink in 500 ms halves,
  // and 8.6 s in the card is in a dim half.
  await clock.advance(8600)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expectEnds(at, bottomOf(card), ' high ─╯')
    expectStyle(at, card, 'high', 'dimmed')
  }, PANE)
})

// ---- Snapshot writes, stale state, explicit dim, fallback dim, boundary ----

// A main-loop turn ends (no agentId): the mod refreshes its cards from the listing.
function turnComplete($: any, turnId: string) {
  return $.turn.complete({ answer: 'done', durationMs: 1, isAborted: false, reason: 'answer', turnId })
}

// Scenario: a card keeps the value of a turn that ended after the last draw
// (the agent.report snapshot write)  (B-168)
test('B-168 An agent.report keeps the value of the turn that ended after the last refresh', async ($, on) => {
  const h = harness($, on)
  h.agents = [agentInfo('a-1', ran('medium'))]
  await start($)
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed with medium`, bottomOf(cardOf(tree, 'a-1')), ' medium ─╯')
  }, PANE)

  // The listing moves on to "high" (the card still holds "medium"); the agent
  // reports, and only then leaves the listing.
  h.agents = [agentInfo('a-1', ran('high'))]
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed with high`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
  await report($, 'a-1', 'completed', 'done')
  h.agents = []

  // Guards: the card write of `agent.report` (register.tsx, withEffort(node, reporting)).
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) after the report`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
})

// Scenario: the same through the end of a main turn (the turn.complete snapshot write)  (B-168)
test('B-168 A main turn.complete keeps the value of the turn that ended after the last refresh', async ($, on) => {
  const h = harness($, on)
  h.agents = [agentInfo('a-1', ran('medium'))]
  await start($)
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed with medium`, bottomOf(cardOf(tree, 'a-1')), ' medium ─╯')
  }, PANE)

  h.agents = [agentInfo('a-1', ran('high'))]
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed with high`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
  await turnComplete($, 't-1')
  h.agents = []

  // Guards: the card refresh of the main `turn.complete` (register.tsx, reconcileNodes -> withEffort).
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) after the turn`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
  }, PANE)
})

// Clears the mod's "mainEffort" state to empty on request, as if the stored value
// were lost, until the mod writes that key again. Reads and writes pass through.
const MAIN_EFFORT_KEY = { plugin: 'flow-viewer', key: 'mainEffort' } as const
function clearableMainEffort(on: any) {
  const clear = { on: false }
  on('state.get', MAIN_EFFORT_KEY, async (_: any, e: any, next: any) => {
    const read = await next(e)

    return clear.on ? { ...read, value: { ...read.value, value: {} } } : read
  })
  on('state.set', MAIN_EFFORT_KEY, async (_: any, e: any, next: any) => {
    const result = await next(e)
    clear.on = false

    return result
  })

  return clear
}

// Scenario: the Boss card shows the level of a main step even when the stored
// value was lost and the same level comes again  (B-173)
test('B-173 A main step with the same level shows it again after the stored value is cleared', async ($, on) => {
  const h = harness($, on)
  const clear = clearableMainEffort(on)
  await start($)

  await step($, h, { effort: 'high' })
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) after the first step`, bottomOf(bossOf(tree)), ' high ─╯')
  }, PANE)

  // The stored level is gone; the next main step asks for "high" again.
  clear.on = true
  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) cleared: ${bottomOf(bossOf(tree))}`).toBe(`(${surface}) cleared: ${bottomBorder(BOSS_WIDTH, 'idle')}`)
  }, PANE)
  await step($, h, { effort: 'high' })

  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) after the second step`, bottomOf(bossOf(tree)), ' high ─╯')
  }, PANE)
})

// The `dimColor` the label's own Text carries: one entry per element that holds
// the label text as a direct string child (undefined = not set).
function ownDims(node: any, label: string): (boolean | undefined)[] {
  const out: (boolean | undefined)[] = []
  const walk = (n: any) => {
    if (n === null || typeof n !== 'object') return
    const kids: any[] = Array.isArray(n.children) ? n.children : []
    if (kids.some(k => typeof k === 'string' && k.includes(label))) out.push(n.props?.dimColor)
    for (const kid of kids) walk(kid)
  }
  walk(node)

  return out
}

function ownDimShown(node: any, label: string): 'absent' | 'false' | 'true' | 'unset' {
  const dims = ownDims(node, label)
  if (dims.length === 0) return 'absent'
  if (dims.some(dim => dim === false)) return 'false'

  return dims.every(dim => dim === true) ? 'true' : 'unset'
}

function expectOwnDim(at: string, node: any, label: string, want: 'true' | 'not false') {
  const shown = ownDimShown(node, label)
  const ok = want === 'true' ? shown === 'true' : shown === 'true' || shown === 'unset'
  expect(`${at} label's own dimColor: ${ok ? want : shown}`).toBe(`${at} label's own dimColor: ${want}`)
}

// Scenario: a plain label never sets dimColor to false itself, a "set" label sets it true  (B-164, B-165)
test('B-164 A subagent card\'s label sets dimColor true or leaves it unset, never false', async ($, on) => {
  const h = harness($, on)
  await start($)
  // a-1 ran (plain label "high"); a-2 has only its configured effort ("set high", dimmed).
  h.agents = [agentInfo('a-1', ran('high')), agentInfo('a-2', { effort: 'high' })]
  await spawn($, h, 'a-1')
  await spawn($, h, 'a-2')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectOwnDim(`${at} a-1 (ran)`, cardOf(tree, 'a-1'), 'high', 'not false')
    expectOwnDim(`${at} a-2 (set)`, cardOf(tree, 'a-2'), 'set high', 'true')
  }, PANE)
})

test('B-173 The Boss card\'s label sets dimColor true or leaves it unset, never false', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)

  await eachSurface($, (tree, surface) => {
    expectOwnDim(`(${surface}) set`, bossOf(tree), 'set xhigh', 'true')
  }, PANE)

  await step($, h, { effort: 'medium' })
  await eachSurface($, (tree, surface) => {
    expectOwnDim(`(${surface}) ran`, bossOf(tree), 'medium', 'not false')
  }, PANE)
})

// The first drawn node of a bordered fallback card (or any node) with the text rows.
const fallbackRowNodes = (card: any): any[] =>
  elems(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end')

// Scenario: the " · set C" segment of a fallback card is dimmed  (B-181)
test('B-181 The configured-effort segment of a fallback agent card is dimmed', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', effort: 'high' })]
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const first = fallbackRowNodes(card)[0]
    expectEnds(at, textOf(first), ' · set high')
    expectStyle(at, first, 'set high', 'dimmed')
  }, paneProps(60))
})

// Scenario: the fallback segment appears at the exact width where it fits whole  (B-181)
// The first row is "Résumé · architect · running" (6 + 22 characters) and the
// segment " · high" 7: the room left is card width - 2 - 28, so the segment fits
// from card width 37, which is 39 pane columns (depth 1 takes LANE = 2).
test('B-181 The segment shows at the exact width where it fits whole and not one column less', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', ...ran('high') })]
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) 37 columns`
    const first = fallbackRowNodes(cardOf(tree, 'a-1'))[0]
    expectEnds(at, textOf(first), ' · high')
  }, paneProps(37 + LANE))

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) 36 columns`
    const first = fallbackRowNodes(cardOf(tree, 'a-1'))[0]
    const row = textOf(first)
    expect(`${at} first row ends with " · high" = ${row.endsWith(' · high')}`).toBe(`${at} first row ends with " · high" = false`)
    expect(`${at} first row ends with "running" = ${row.endsWith('running')}`).toBe(`${at} first row ends with "running" = true`)
    expect(`${at} first row has "high" = ${row.includes('high')}`).toBe(`${at} first row has "high" = false`)
  }, paneProps(36 + LANE))
})

// ---- No card label holds the word "effort" ----

// Scenario: No card label contains the word "effort"  (B-238)
test('B-238 No card label contains the word "effort"', async ($, on) => {
  // a-1 ran with "high"; a-2 has only its configured "high"; a-3 ran with a numeric
  // budget; a-4 is a bordered fallback card (a name outside the allowed set) with
  // a configured "high"; the session runs as agent "boss" with "effort: xhigh".
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: xhigh')
  await start($)
  h.agents = [
    agentInfo('a-1', ran('high')),
    agentInfo('a-2', { effort: 'high' }),
    agentInfo('a-3', ran(4096)),
    agentInfo('a-4', { name: 'Résumé', description: '\u{1F600}', effort: 'high' }),
  ]
  await spawn($, h, 'a-1')
  await spawn($, h, 'a-2')
  await spawn($, h, 'a-3')
  await spawn($, h, 'a-4', { name: 'Résumé', description: '\u{1F600}' })

  // Before a main step: the Boss card shows its configured level, "set xhigh".
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) before the main step`
    expect(`${at} pane text has "effort" = ${textOf(tree).includes('effort')}`).toBe(`${at} pane text has "effort" = false`)
    expectEnds(`${at} a-1`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
    expectEnds(`${at} a-2`, bottomOf(cardOf(tree, 'a-2')), ' set high ─╯')
    expectEnds(`${at} a-3`, bottomOf(cardOf(tree, 'a-3')), ' 4096 ─╯')
    expectEnds(`${at} a-4`, fallbackRows(cardOf(tree, 'a-4'))[0] ?? '', ' · set high')
    expectEnds(`${at} Boss`, bottomOf(bossOf(tree)), ' set xhigh ─╯')
  }, paneProps(60))

  // After a main step with "medium": the Boss card shows "medium"; no card changes otherwise.
  await step($, h, { effort: 'medium' })
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) after the main step`
    expect(`${at} pane text has "effort" = ${textOf(tree).includes('effort')}`).toBe(`${at} pane text has "effort" = false`)
    expectEnds(`${at} a-1`, bottomOf(cardOf(tree, 'a-1')), ' high ─╯')
    expectEnds(`${at} a-2`, bottomOf(cardOf(tree, 'a-2')), ' set high ─╯')
    expectEnds(`${at} a-3`, bottomOf(cardOf(tree, 'a-3')), ' 4096 ─╯')
    expectEnds(`${at} a-4`, fallbackRows(cardOf(tree, 'a-4'))[0] ?? '', ' · set high')
    expectEnds(`${at} Boss`, bottomOf(bossOf(tree)), ' medium ─╯')
  }, paneProps(60))
})
