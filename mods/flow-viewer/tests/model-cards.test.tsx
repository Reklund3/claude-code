// Tests for the model label on the flow-viewer cards: B-196, B-198 to B-208 and
// B-211 to B-215, B-239 and B-240 of the "Model on the Flow Viewer cards" contract. Every card on
// the Pipeline flow pane shows the model its agent runs on in the right group of
// the card's bottom border ("╰─ L ─ ... ─ sonnet 5.5 · high ─╯", the model
// before the effort label), and in a bordered fallback
// row as " · sonnet 5.5" before the label segment; when the level does not fit
// there but the model does, the fallback row shows the model alone (B-239, B-240). An agent card shows the
// listing's `AgentInfo.model` (not the spawn answer, not the lastRequest model);
// the Boss card shows `$.session.model()`, read on each draw (not boss.md).
// B-197, B-209 and B-210 (the width tables) belong to model-params.
//
// Written before the implementation exists. This file imports nothing of the mod
// (no ./model module; the runner rejects dynamic import() and the pure helpers
// are another file's): it drives the real pane through `register`, with doubles
// beneath it that stand for the engine.
//   - the listing (`$.agent.list()`) carries an agent's `model`, `effort` and
//     `lastRequest`;
//   - the session's model is what `h.mainModel` makes `session.model` answer
//     (unset = the call is refused; see hooks/harness.ts);
//   - a model switch is raised as `$.classic.PostModelSwitch(...)`, as the other
//     classic.* events are (`$.classic.SessionStart`); the stub beneath the mod
//     answers `{}`. The pane's invalidation (`$.ui.invalidate`) is observed with a
//     `ui.invalidate` stub beneath the mod that counts its calls.
//
// The kit's `$.turn.step(...)` stream has no `.result`, so `step` reads it to its
// end with a manual `next()` loop.
//
// Reading the pane: a grid card or the Boss card draws its border in its text, so
// its bottom border is the last line of its text; a label is "dimmed" when the
// text leaf that holds it sits under a Text whose `dimColor` is true (its own, or
// the card's, as an expiring card dims whole). At 40 columns an agent card is 38
// wide (36 inside; depth 1 takes LANE = 2), the Boss card 40 wide (38 inside).
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, eachSurface, elems, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

const PANE = paneProps(40)
const AGENT_WIDTH = 40 - LANE
const BOSS_WIDTH = 40
// A pane wide enough for an agent card to keep its type, status and full model on
// the bottom border: 60 columns, an agent card 58 wide (56 inside). At 38 wide
// the status outranks the effort and the model drops before the type does, so
// the model of a card shows only here.
const WIDE = paneProps(60)
const AGENT_WIDE = 60 - LANE

const SONNET = 'claude-sonnet-5-5'
const HAIKU = 'claude-haiku-5-5'
const OPUS = 'claude-opus-5-5'

const BOSS_FILE = '/repo/.claude/agents/boss.md'
const bossFile = (...lines: string[]) => `---\nname: boss\ndescription: Orchestrator\n${lines.join('\n')}${lines.length ? '\n' : ''}---\nYou are the Boss.\n`

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own.
function harness($: any, on: any, agentType?: string) {
  const h = baseHarness($, on)
  if (agentType !== undefined) h.agentType = agentType
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.files = {} as Record<string, string>
  h.reads = [] as string[]
  h.stepCount = 0
  h.stepResult = undefined as any
  // Every ui.invalidate the mod called.
  h.invalidations = 0
  // The `event` each of them named (the argument of `$.ui.invalidate(event)`).
  h.invalidated = [] as string[]
  h.switches = [] as any[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.invalidate', (_: any, e: any) => {
    h.invalidations += 1
    h.invalidated.push(e.event)

    return { value: undefined }
  })
  on('classic.PostModelSwitch', (_: any, e: any) => {
    h.switches.push({ ...e })

    return {}
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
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

// What the listing holds once the agent's loop has sent a request. The request's
// own model is "test-model" unless the row says otherwise.
const ran = (effort: string | number, model = 'test-model') => ({ lastRequest: { at: T, model, effort } })

// The main loop spawns `agentId`; the engine answers it.
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string) {
  return $.agent.report({ agentId, subagentType: 'architect', provider: PROVIDER, status, text })
}

// One model request: the stream is read to its end (the kit's own stream has no
// `.result`). A step with no `agentId` is the main loop's; `over` carries the
// step's `model`, `effort` and `agentId`.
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

// Whether the text leaves that hold `word` are dimmed: a leaf is dimmed when it
// or any element above it (inside `node`) has `dimColor` true.
function styleOf(node: any, word: string): 'absent' | 'dimmed' | 'plain' | 'mixed' {
  const leaves: boolean[] = []
  const walk = (n: any, dim: boolean) => {
    if (typeof n === 'string') {
      if (n.includes(word)) leaves.push(dim)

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

function expectStyle(at: string, node: any, word: string, style: 'dimmed' | 'plain') {
  expect(`${at} "${word}" is ${styleOf(node, word)}`).toBe(`${at} "${word}" is ${style}`)
}

// The line must end with `part`; a failure shows the whole line.
function expectEnds(at: string, line: string, suffix: string) {
  expect(`${at} ${line.endsWith(suffix) ? suffix : line}`).toBe(`${at} ${suffix}`)
}
function expectHas(at: string, text: string, part: string, has: boolean) {
  expect(`${at} has "${part}" = ${text.includes(part)}`).toBe(`${at} has "${part}" = ${has}`)
}

// ---- Absence ----

// Scenario: A card with no known model draws its border as today  (B-196)
test('B-196 A card with no known model draws its border as the effort contract gives it', async ($, on) => {
  // No agent is listed with a "model" and "session.model" is refused (h.mainModel
  // stays unset). Each card carries the effort the effort contract gives it, so a
  // border that changed in any way shows: plain, "set C", "R", and the
  // Boss card with a main step's effort.
  const h = harness($, on)
  expect(h.mainModel).toBeUndefined()
  await start($)
  h.agents = [agentInfo('a-1'), agentInfo('a-2', ran('high')), agentInfo('a-3', { effort: 'high' })]
  await spawn($, h, 'a-1')
  await spawn($, h, 'a-2')
  await spawn($, h, 'a-3')
  await step($, h, { effort: 'medium' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expect(`${at} a-1 ${bottomOf(cardOf(tree, 'a-1'))}`).toBe(`${at} a-1 ${bottomBorder(AGENT_WIDTH, 'architect · running')}`)
    // At 38 wide `architect · running` and the label (`high`, `set high`) fit together.
    expect(`${at} a-2 ${bottomOf(cardOf(tree, 'a-2'))}`).toBe(`${at} a-2 ${bottomBorder(AGENT_WIDTH, 'architect · running', 'high')}`)
    expect(`${at} a-3 ${bottomOf(cardOf(tree, 'a-3'))}`).toBe(`${at} a-3 ${bottomBorder(AGENT_WIDTH, 'architect · running', 'set high')}`)
    // The unnamed Boss is working while its children run, and retains its effort.
    expect(`${at} Boss ${bottomOf(bossOf(tree))}`).toBe(`${at} Boss ${bottomBorder(BOSS_WIDTH, 'working', 'medium')}`)
  }, PANE)
})

// ---- Subagent cards ----

// Scenario: A subagent card shows its listed model on the right  (B-198)
test('B-198 A subagent card shows its listed model on the right', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { model: SONNET, ...ran('high') })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const bottom = bottomOf(cardOf(tree, 'a-1'))
    expect(`${at} bottom border is ${Array.from(bottom).length} columns wide`).toBe(`${at} bottom border is ${AGENT_WIDE} columns wide`)
    // The model sits on the right, before the effort label.
    expect(`${at} ${bottom}`).toBe(`${at} ${bottomBorder(AGENT_WIDE, 'architect · running', 'sonnet 5.5 · high')}`)
  }, WIDE)
})

// Scenario: The model shows before the first request and is not dimmed  (B-199)
test('B-199 The model shows before the first request and is not dimmed', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expect(`${at} ${bottomOf(card)}`).toBe(`${at} ${bottomBorder(AGENT_WIDE, 'architect · running', 'sonnet 5.5')}`)
    expectStyle(at, card, 'sonnet 5.5', 'plain')
  }, WIDE)
})

// Scenario: The listing's model is shown, not the answered or spawned one  (B-200)
test('B-200 The listing\'s model is shown, not the answered or spawned one', async ($, on) => {
  // The spawn answers model "test-model" and so does the listing's lastRequest.
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { model: SONNET, ...ran('high', 'test-model') })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const text = textOf(tree)
    expectHas(at, text, 'sonnet 5.5', true)
    expectHas(at, text, 'test-model', false)
  }, WIDE)
})

// Scenario: The live listing wins over the snapshot  (B-201)
test('B-201 The live listing wins over the snapshot', async ($, on) => {
  // The rebuild at session start stores the listing's model on the card (as B-167
  // does for the effort): card "a-1" holds a snapshot of "claude-opus-5-5".
  const h = harness($, on)
  h.agents = [agentInfo('a-1', { model: OPUS })]
  await start($)
  await eachSurface($, (tree, surface) => {
    expectHas(`(${surface}) while listed with opus, border`, bottomOf(cardOf(tree, 'a-1')), 'opus 5.5', true)
  }, WIDE)

  // The listing now says sonnet: the pane shows the listing.
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) now listed with sonnet, border`
    const bottom = bottomOf(cardOf(tree, 'a-1'))
    expectHas(at, bottom, 'sonnet 5.5', true)
    expectHas(at, bottom, 'opus', false)
  }, WIDE)
})

// Scenario: A long prefixed id replaces the old model on the card  (MN-07)
test('MN-07 A long prefixed id replaces the old model on the card', async ($, on) => {
  // The listed id is longer than 64 characters as written; the name it holds is
  // short. It must replace the snapshot the rebuild stored, not leave it on show.
  const h = harness($, on)
  h.agents = [agentInfo('a-1', { model: 'claude-opus-4-6' })]
  await start($)
  await eachSurface($, (tree, surface) => {
    expectHas(`(${surface}) while listed with opus, border`, bottomOf(cardOf(tree, 'a-1')), 'opus 4.6', true)
  }, WIDE)

  h.agents = [agentInfo('a-1', { model: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-mythos-preview' })]
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) now listed with the ARN, border`
    const bottom = bottomOf(cardOf(tree, 'a-1'))
    expectHas(at, bottom, 'mythos-preview', true)
    expectHas(at, bottom, 'opus', false)
  }, WIDE)
})

// Scenario: A finished agent keeps its model after it leaves the listing  (B-202)
test('B-202 A finished agent keeps its model after it leaves the listing', async ($, on) => {
  const h = harness($, on)
  mock.clock(on, { now: T })
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await start($)
  await report($, 'a-1', 'completed', 'done')

  // The listing no longer holds "a-1"; no time has passed, so its card has not expired.
  h.agents = []
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface})`, bottomOf(cardOf(tree, 'a-1')), ' sonnet 5.5 ─╯')
  }, WIDE)
})

// An empty listed model is not a model: it does not overwrite the snapshot.
test('B-202 an empty listed model does not overwrite the snapshot', async ($, on) => {
  const h = harness($, on)
  mock.clock(on, { now: T })
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await start($)
  await report($, 'a-1', 'completed', 'done')

  // The listing no longer holds "a-1": the snapshot holds sonnet 5.5.
  h.agents = []
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) not listed`, bottomOf(cardOf(tree, 'a-1')), ' sonnet 5.5 ─╯')
  }, WIDE)

  // The listing shows the same agent again, with model "".
  h.agents = [agentInfo('a-1', { model: '' })]
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed with an empty model`, bottomOf(cardOf(tree, 'a-1')), ' sonnet 5.5 ─╯')
  }, WIDE)
})

// Scenario: A rebuild restores each card's model  (B-203)
test('B-203 A rebuild restores each card\'s model', async ($, on) => {
  // The mod's card state is empty: the listing alone builds the card at session start.
  const h = harness($, on)
  h.agents = [agentInfo('a-1', { model: HAIKU })]
  await start($)
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) listed`, bottomOf(cardOf(tree, 'a-1')), ' haiku 5.5 ─╯')
  }, WIDE)

  // The listing no longer holds "a-1": the value the rebuild stored on the card
  // is all there is (as B-169 does for the effort).
  h.agents = []
  await eachSurface($, (tree, surface) => {
    expectEnds(`(${surface}) not listed`, bottomOf(cardOf(tree, 'a-1')), ' haiku 5.5 ─╯')
  }, WIDE)
})

// ---- Boss card ----

// Scenario: The Boss card shows the main loop's model from the session  (B-204)
test('B-204 The Boss card shows the main loop\'s model from the session', async ($, on) => {
  const h = harness($, on)
  h.mainModel = HAIKU
  await start($)

  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${bottomOf(bossOf(tree))}`).toBe(`(${surface}) ${bottomBorder(BOSS_WIDTH, 'idle', 'haiku 5.5')}`)
  }, PANE)
})

// Scenario: The Boss card never reads the model from an agent file  (B-205)
// The session runs as agent "boss"; boss.md has "model: claude-opus-5-5".
// Split in two so each half is classified on its own: the Boss card shows the
// session's model, and shows no "opus" from the file.
test('B-205 The Boss card shows the session model although boss.md names another', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile(`model: ${OPUS}`)
  h.mainModel = HAIKU
  await start($)

  await eachSurface($, (tree, surface) => {
    expectHas(`(${surface}) Boss card`, textOf(bossOf(tree)), 'haiku 5.5', true)
  }, PANE)
})

test('B-205 The Boss card shows no model from boss.md', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile(`model: ${OPUS}`)
  h.mainModel = HAIKU
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectHas(`${at} Boss card`, textOf(bossOf(tree)), 'opus', false)
    expectHas(`${at} pane`, textOf(tree), 'opus', false)
  }, PANE)
  // The file was reachable: boss.md was read (for the Boss card's colour), so the
  // absence above is the rule's, not an unreadable fixture.
  expect(h.reads.filter((path: string) => path.endsWith('/boss.md')).length).toBeGreaterThan(0)
})

// Guard against a future fallback to boss.md: "session.model" is refused (h.mainModel
// stays unset) and boss.md has "model: claude-opus-5-5". The Boss card shows no
// model, so its border is the effort-only one (here none: no main step has run).
test('B-205 A refused session.model does not fall back to the model in boss.md', async ($, on) => {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile(`model: ${OPUS}`)
  expect(h.mainModel).toBeUndefined()
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectHas(`${at} pane`, textOf(tree), 'opus', false)
    expect(`${at} Boss ${bottomOf(bossOf(tree))}`).toBe(`${at} Boss ${bottomBorder(BOSS_WIDTH, 'boss · idle')}`)
  }, PANE)
  // The file was reachable: boss.md was read, so the absence is the rule's.
  expect(h.reads.filter((path: string) => path.endsWith('/boss.md')).length).toBeGreaterThan(0)
})

// Scenario: A session that runs as no agent still shows the session model  (B-206)
test('B-206 A session that runs as no agent still shows the session model', async ($, on) => {
  // No agentType: session.info answers none, and no classic.SessionStart names one.
  const h = harness($, on)
  h.mainModel = SONNET
  await start($)
  expect(h.agentType).toBeUndefined()

  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) ${bottomOf(bossOf(tree))}`).toBe(`(${surface}) ${bottomBorder(BOSS_WIDTH, 'idle', 'sonnet 5.5')}`)
  }, PANE)
})

// Scenario: Model steps do not change the Boss card's model  (B-207)
test('B-207 Model steps do not change the Boss card\'s model', async ($, on) => {
  const h = harness($, on)
  h.mainModel = HAIKU
  await start($)
  h.agents = [agentInfo('a-1')]
  await spawn($, h, 'a-1')

  await step($, h, { model: OPUS })
  await step($, h, { model: OPUS, agentId: 'a-1' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    expectHas(`${at} Boss card`, textOf(bossOf(tree)), 'haiku 5.5', true)
    expectHas(`${at} pane`, textOf(tree), 'opus', false)
  }, PANE)
})

// Scenario: A model switch redraws the pane  (B-208)
test('B-208 A model switch redraws the pane', async ($, on) => {
  const h = harness($, on)
  h.mainModel = HAIKU
  await start($)
  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) before the switch ${bottomOf(bossOf(tree))}`).toBe(`(${surface}) before the switch ${bottomBorder(BOSS_WIDTH, 'idle', 'haiku 5.5')}`)
  }, PANE)

  // "session.model" starts answering sonnet and the engine raises the event. The
  // invalidation is observed as a call of `ui.invalidate` beneath the mod, counted
  // from just before the event (the mod's other hooks are not running).
  h.mainModel = SONNET
  const before = h.invalidations
  await $.classic.PostModelSwitch({} as any)
  expect(`ui.invalidate calls after the event: ${h.invalidations > before ? 'at least one' : h.invalidations - before}`).toBe('ui.invalidate calls after the event: at least one')
  // The pane is what was invalidated: "ui.render" is among the events the calls
  // after the event named.
  const named = h.invalidated.slice(before)
  expect(`ui.invalidate events after the event: ${named.includes('ui.render') ? 'ui.render' : JSON.stringify(named)}`).toBe('ui.invalidate events after the event: ui.render')
  // The event reached the engine's end (the mod passes it on).
  expect(h.switches).toHaveLength(1)

  await eachSurface($, (tree, surface) => {
    expect(`(${surface}) after the switch ${bottomOf(bossOf(tree))}`).toBe(`(${surface}) after the switch ${bottomBorder(BOSS_WIDTH, 'idle', 'sonnet 5.5')}`)
  }, PANE)
})

// ---- Layout ----

// Scenario: The model adds no row  (B-211)
test('B-211 The model adds no row', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    // The model is on the card (else the row count below says nothing).
    expectEnds(at, bottomOf(card), ' sonnet 5.5 ─╯')
    expect(`${at} card lines = ${linesOf(card).length}`).toBe(`${at} card lines = 5`)
    expect(`${at} gutter lines = ${linesOf(gutterOf(tree, 'a-1')).length}`).toBe(`${at} gutter lines = 5`)
  }, WIDE)
})

// The rows a bordered fallback card draws: its truncated Texts, in order.
const fallbackRows = (card: any): string[] =>
  elems(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end').map(textOf)

// Scenario: A fallback agent card puts the model before the effort, only when it fits whole  (B-212)
test('B-212 A fallback agent card puts the model before the effort, only when it fits whole', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', model: SONNET, ...ran('high') })]
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })

  // Wide enough for the first row ("Résumé · architect · running", 28 characters),
  // " · sonnet 5.5" (13) and " · high" (7): 50 columns of card (room 20); this
  // card is 68 wide.
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) wide`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} text rows = ${rows.length}`).toBe(`${at} text rows = 3`)
    expectEnds(at, rows[0] ?? '', ' · sonnet 5.5 · high')
  }, paneProps(70))

  // Wide enough only for the level segment (the 44-column card: 14 columns left
  // after the first row; the model and the level both need 20, a 50-column card).
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) effort only`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} text rows = ${rows.length}`).toBe(`${at} text rows = 3`)
    expectEnds(at, rows[0] ?? '', ' · high')
    expectHas(at, rows[0] ?? '', 'sonnet', false)
  }, paneProps(44 + LANE))
})

// Scenario: The Boss fallback reads name, status, model, effort, then message  (B-213)
test('B-213 The Boss fallback reads name, status, model, effort, then message', async ($, on) => {
  // The Boss card shows the session's agent type as its name; a name with a
  // character outside the allowed set (Ω, as effort-cards B-182 does) makes it a bordered Box.
  const h = harness($, on, 'RésuméΩ')
  h.mainModel = HAIKU
  await start($)
  // A report from a top-level agent is the Boss card's message.
  await spawn($, h, 'a-1')
  await report($, 'a-1', 'completed', 'done text')
  await step($, h, { effort: 'high' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const boss = bossOf(tree)
    expect(`${at} borderStyle = ${boss.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    // The name, the status, " · haiku 5.5", " · high", then " · " and the message.
    const text = textOf(boss)
    const inOrder = /^RésuméΩ \S+ · haiku 5\.5 · high · done text/.test(text)
    expect(`${at} ${inOrder ? 'name, status, model, effort, message' : text}`).toBe(`${at} name, status, model, effort, message`)
  }, paneProps(60))
})

// ---- Expiry and dimming ----

// Scenario: An expiring card's model dims with the card  (B-214)
test('B-214 An expiring card\'s model dims with the card', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  // The listing keeps holding "a-1", so the model is the listing's (B-202 covers
  // the snapshot after the agent leaves it).
  h.agents = [agentInfo('a-1', { model: SONNET })]
  await start($)
  await report($, 'a-1', 'completed', 'done')

  // The card finished at T and lives 10 s; its last 2 s blink in 500 ms halves,
  // and 8.6 s in the card is in a dim half (as effort-cards B-183 reaches it).
  await clock.advance(8600)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expectEnds(at, bottomOf(card), ' sonnet 5.5 ─╯')
    expectStyle(at, card, 'sonnet 5.5', 'dimmed')
  }, WIDE)
})

// Scenario: A dimmed "set" effort does not dim the model  (B-215)
test('B-215 A dimmed "set" effort does not dim the model', async ($, on) => {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { model: SONNET, effort: 'high' })]
  await spawn($, h, 'a-1')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    const bottom = bottomOf(card)
    expectEnds(at, bottom, ' sonnet 5.5 · set high ─╯')
    expectStyle(at, card, 'set high', 'dimmed')
    expectStyle(at, card, 'sonnet 5.5', 'plain')
  }, WIDE)
})

// ---- The model alone when the level does not fit ----

const fallbackRowNodes = (card: any): any[] =>
  elems(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end')

const FALLBACK_LEAD = 'Résumé · architect · running'

// A fallback agent card: the title "Résumé" with a description the card cannot
// draw plainly (an emoji) makes it a bordered Box. The first row is 28 columns
// wide, so the room left for the segments is the card's width less 2 less 28
// (the card is `width` columns wide: `width + LANE` pane columns, depth 1).
// The agent has the model "claude-haiku-5-5" (" · haiku 5.5": 12 columns) and the
// configured level "medium" (" · set medium": 13 columns), and no lastRequest.
async function modelAloneCard($: any, on: any, width: number, check: (first: any, row: string, at: string) => void) {
  const h = harness($, on)
  await start($)
  h.agents = [agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', model: HAIKU, effort: 'medium' })]
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) ${width} columns`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} text rows = ${rows.length}`).toBe(`${at} text rows = 3`)
    check(fallbackRowNodes(card)[0], rows[0] ?? '', at)
  }, paneProps(width + LANE))
}

// Scenario Outline: A fallback agent card shows the model alone when the level does not fit  (B-239)
test('B-239 A fallback agent card shows model and level when both fit whole (55 columns)', async ($, on) => {
  await modelAloneCard($, on, 55, (_first, row, at) => {
    expect(`${at} ${row}`).toBe(`${at} ${FALLBACK_LEAD} · haiku 5.5 · set medium`)
  })
})

test('B-239 A fallback agent card keeps the level, not the model, when both do not fit (54 columns)', async ($, on) => {
  await modelAloneCard($, on, 54, (first, row, at) => {
    expect(`${at} ${row}`).toBe(`${at} ${FALLBACK_LEAD} · set medium`)
    expectStyle(at, first, 'set medium', 'dimmed')
  })
})

test('B-239 A fallback agent card shows the level alone when it just fits (43 columns)', async ($, on) => {
  await modelAloneCard($, on, 43, (first, row, at) => {
    expect(`${at} ${row}`).toBe(`${at} ${FALLBACK_LEAD} · set medium`)
    expectStyle(at, first, 'set medium', 'dimmed')
  })
})

test('B-239 A fallback agent card shows the model alone when the level does not fit (42 columns)', async ($, on) => {
  await modelAloneCard($, on, 42, (first, row, at) => {
    expect(`${at} ${row}`).toBe(`${at} ${FALLBACK_LEAD} · haiku 5.5`)
    expectStyle(at, first, 'haiku 5.5', 'plain')
    expectHas(at, row, 'medium', false)
  })
})

test('B-239 A fallback agent card shows neither when neither fits (41 columns)', async ($, on) => {
  await modelAloneCard($, on, 41, (_first, row, at) => {
    expect(`${at} ${row}`).toBe(`${at} ${FALLBACK_LEAD}`)
  })
})

// The Boss fallback: the session runs as agent "boss" with "effort: medium" in
// boss.md and no main step; the session's model is "claude-haiku-5-5". A report
// from a top-level agent whose text the card cannot draw plainly (an emoji) is the
// Boss card's message, so the card is a bordered Box. The room for the segments is
// the card's columns less 2 less the name less the status less 1.
async function bossModelAlone($: any, on: any, room: number, check: (boss: any, text: string, at: string, nameAndStatus: string) => void) {
  const h = harness($, on, 'boss')
  h.files[BOSS_FILE] = bossFile('effort: medium')
  h.mainModel = HAIKU
  await start($)
  await spawn($, h, 'a-1')
  await report($, 'a-1', 'completed', '\u{1F680} shipped')

  // The name is the agent type as the card writes it ("Boss"); the status is
  // whatever the card shows. Read both where they surely fit.
  const ui = await drawPane($, 'terminal', paneProps(70))
  const wide = textOf(bossOf(await ui.drawn()))
  await ui.unmount()
  const [, name, status] = /^(\S+) (\S+)/.exec(wide) ?? []
  expect(`Boss row at 70 columns starts with the name "Boss" and a status: ${name === 'Boss' && status !== undefined ? 'yes' : wide}`).toBe('Boss row at 70 columns starts with the name "Boss" and a status: yes')
  const columns = room + 2 + Array.from(name as string).length + Array.from(status as string).length + 1

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) room ${room} (${columns} columns)`
    const boss = bossOf(tree)
    expect(`${at} borderStyle = ${boss.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    check(boss, textOf(boss), at, `${name} ${status}`)
  }, paneProps(columns))
}

// Scenario: The Boss fallback shows the model alone when the level does not fit  (B-240)
test('B-240 The Boss fallback shows the model alone when the level does not fit (room 12)', async ($, on) => {
  await bossModelAlone($, on, 12, (boss, text, at, nameAndStatus) => {
    // The row: name, status, the model, then " · " and the message.
    const want = `${nameAndStatus} · haiku 5.5 · \u{1F680} shipped`
    expect(`${at} ${text.startsWith(want) ? want : text}`).toBe(`${at} ${want}`)
    expectHas(at, text, 'medium', false)
    expectStyle(at, boss, 'haiku 5.5', 'plain')
  })
})

test('B-240 The Boss fallback shows the level alone when it just fits (room 13)', async ($, on) => {
  await bossModelAlone($, on, 13, (boss, text, at, nameAndStatus) => {
    const want = `${nameAndStatus} · set medium · \u{1F680} shipped`
    expect(`${at} ${text.startsWith(want) ? want : text}`).toBe(`${at} ${want}`)
    expectHas(at, text, 'haiku', false)
    expectStyle(at, boss, 'set medium', 'dimmed')
  })
})
