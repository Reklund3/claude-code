// Native pane tests for the card layout: the type and status move to the bottom
// border, the description takes row 2, the message takes rows 3 and 4 (B-216 to
// B-219 and B-221 to B-225 of the card-layout-groups contract). B-220 and the
// unit tests belong to another slice.
//
// Written before the layout exists. This file imports only LANE (the gutter width)
// from ./packetRoutes: it
// drives the real pane through `register`, with doubles beneath it that stand
// for the engine (see hooks/harness.ts):
//   - the listing (`$.agent.list()`) carries an agent's `parentId`, `name`,
//     `model` and `lastRequest.effort`;
//   - the session's model is `h.mainModel`, its agent type `h.agentType`, the
//     Boss card's turn effort the `effort` of a main-loop `turn.step`;
//   - a branch comes from `vcs.list` / `vcs.detect`: the session copy is
//     "/repo", the copy "/repo-wt" is a linked worktree on `feat/x`.
//
// Widths: a top-level agent card is the pane width less LANE (its gutter), and each
// level of nesting takes LANE more. The tests ask for the pane width that gives the
// contract's card width (a 50-column card needs a pane of 52 columns when it is top-level
// and 54 for a coder under its lead). The Boss card is as wide as the pane.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, eachSurface, elems, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000
const SONNET = 'claude-sonnet-5-5'
const HAIKU = 'claude-haiku-5-5'
const OPUS = 'claude-opus-5-5'

const TOP_50 = paneProps(50 + LANE)
const NESTED_50 = paneProps(50 + 2 * LANE)

const AGENT_FILE_AT = '/repo/.claude/agents'
const agentFile = (name: string, color: string) => `---\nname: ${name}\ncolor: ${color}\n---\nYou are ${name}.\n`
const BLUE = 'blue_FOR_SUBAGENTS_ONLY'
const GREEN = 'green_FOR_SUBAGENTS_ONLY'

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own.
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.files = {} as Record<string, string>
  h.stepCount = 0
  h.stepResult = undefined as any
  // What `$.vcs.list` answers; empty means "not a Git repo".
  h.listedCopies = [] as any[]
  h.detectHandler = undefined as ((path: string) => any) | undefined

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.usage', () => ({ deny: 'usage unavailable' }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('turn.step', async function* () {
    return h.stepResult
  })
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo/app' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })
  on('classic.CwdChanged', () => ({}))
  on('vcs.list', async () => h.listedCopies.slice())
  on('vcs.detect', async (_: any, e: any) => (h.detectHandler ? h.detectHandler(e.path) : null))

  return h
}

// The session copy "/repo" is on `sessionBranch`; "/repo-wt" is a linked
// worktree on `feat/x`.
function withBranches(h: any, sessionBranch = 'main') {
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) =>
    path.startsWith('/repo-wt')
      ? { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: '1111111222222', branch: 'feat/x', defaultBranch: 'main', remote: null }
      : { vcs: 'git', root: '/repo', mainRoot: null, revision: '0000000111111', branch: sessionBranch, defaultBranch: 'main', remote: null }
}

// An $.agent.list() entry with every field AgentInfo requires.
function info(id: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type: 'coder',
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

const ran = (effort: string, model = 'test-model') => ({ lastRequest: { at: T, model, effort } })

function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
}

function report($: any, agentId: string, subagentType: string, status: 'completed' | 'failed' | 'stopped', text: string) {
  return $.agent.report({ agentId, subagentType, provider: PROVIDER, status, text })
}

// One model request of the main loop: the stream is read to its end.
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

// A coding-lead `cl-1` or test-lead `tl-1`, and its listing entry.
async function lead($: any, h: any, id: string, type: 'coding-lead' | 'test-lead') {
  await spawn($, h, id, { subagentType: type, description: 'implement', name: id })

  return info(id, { type, name: id })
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

type Cell = { ch: string; dim: boolean; color: string | undefined }

// The drawn text of a card as rows of cells: each character with whether it sits
// under a dimmed Text, and the colour of the nearest Text that has one.
function cellsOf(node: any): Cell[][] {
  const rows: Cell[][] = [[]]
  const walk = (n: any, dim: boolean, color: string | undefined) => {
    if (typeof n === 'string') {
      for (const ch of Array.from(n)) {
        if (ch === '\n') rows.push([])
        else rows[rows.length - 1]!.push({ ch, dim, color })
      }

      return
    }
    if (n === null || typeof n !== 'object') return
    const own = typeof n.props?.color === 'string' ? n.props.color : color
    for (const kid of Array.isArray(n.children) ? n.children : []) walk(kid, dim || n.props?.dimColor === true, own)
  }
  walk(node, false, undefined)

  return rows
}

const rowText = (row: Cell[]): string => row.map(c => c.ch).join('')

// The cells of `part` in `row` (its first occurrence), or a readable failure.
function cellsOfPart(at: string, row: Cell[], part: string): Cell[] {
  const text = rowText(row)
  const index = Array.from(text).join('').indexOf(part)
  expect(`${at} row holds "${part}" = ${index >= 0 ? true : text}`).toBe(`${at} row holds "${part}" = true`)

  return row.slice(index, index + Array.from(part).length)
}

// The line must start / end with `part`; a failure shows the whole line.
function expectStarts(at: string, line: string, prefix: string) {
  expect(`${at} ${line.startsWith(prefix) ? prefix : line}`).toBe(`${at} ${prefix}`)
}
function expectEnds(at: string, line: string, suffix: string) {
  expect(`${at} ${line.endsWith(suffix) ? suffix : line}`).toBe(`${at} ${suffix}`)
}

// The rows a bordered fallback card draws: its truncated Texts, in order.
const fallbackRows = (card: any): string[] =>
  elems(card).filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end').map(textOf)

// Scenario: The unnamed coder block                                       (B-216)
test('B-216 The unnamed coder block is exactly five lines at 50 columns', async ($, on) => {
  const h = harness($, on)
  await start($)
  const cl = await lead($, h, 'cl-1', 'coding-lead')
  await spawn($, h, 'a-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S2: Add dot to border' })
  await report($, 'a-1', 'coder', 'completed', 'first pass')
  await spawn($, h, 'a-2', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S2: Add dot to border',
    prompt: 'Implement slice S2: move the type and status to the bottom border',
  })
  const slice = { parentId: 'cl-1', description: 'S2: Add dot to border', model: SONNET }
  h.agents = [cl, info('a-1', { ...slice, ...ran('high', SONNET) }), info('a-2', { ...slice, ...ran('high', SONNET) })]

  await eachSurface($, (tree, surface) => {
    expect(linesOf(cardOf(tree, 'a-2')).map(line => `(${surface}) ${line}`)).toEqual([
      '╭──────────────────── coder ─────────────────────╮',
      '│ S2 · #2 · Add dot to border                    │',
      '│ ▶ Implement slice S2: move the type and status │',
      '│   to the bottom border                         │',
      '╰─ coder · running ────────── sonnet 5.5 · high ─╯',
    ].map(line => `(${surface}) ${line}`))
  }, NESTED_50)
})

// Scenario: The named test-writer block                                   (B-217)
test('B-217 The named test-writer block is exactly five lines at 50 columns', async ($, on) => {
  const h = harness($, on)
  await start($)
  const tl = await lead($, h, 'tl-1', 'test-lead')
  await spawn($, h, 'tw-1', {
    subagentType: 'test-writer',
    parentAgentId: 'tl-1',
    name: 'tw-gaps',
    description: 'T3: Border tiers',
  })
  await report($, 'tw-1', 'test-writer', 'completed', 'Wrote 12 tests; all EXPECTED-RED')
  h.agents = [
    tl,
    info('tw-1', {
      type: 'test-writer',
      name: 'tw-gaps',
      parentId: 'tl-1',
      description: 'T3: Border tiers',
      status: 'completed',
      model: HAIKU,
      effort: 'medium',
      ...ran('medium', HAIKU),
    }),
  ]

  await eachSurface($, (tree, surface) => {
    expect(linesOf(cardOf(tree, 'tw-1')).map(line => `(${surface}) ${line}`)).toEqual([
      '╭─────────────────── tw-gaps ────────────────────╮',
      '│ T3 · #1 · Border tiers                         │',
      '│ ◀ Wrote 12 tests; all EXPECTED-RED             │',
      '│                                                │',
      '╰─ test-writer · completed ─ haiku 5.5 · medium ─╯',
    ].map(line => `(${surface}) ${line}`))
  }, NESTED_50)
})

// Scenario: A role's first-line text takes the status place                (B-218)
test('B-218 A role text STATUS: BLOCKED-AMBIGUOUS shows bottom-left after the type', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'Design cards' })
  await report($, 'arch-1', 'architect', 'completed', 'STATUS: BLOCKED-AMBIGUOUS\nWhich API?')

  await eachSurface($, (tree, surface) => {
    expectStarts(`(${surface})`, bottomOf(cardOf(tree, 'arch-1')), '╰─ architect · STATUS: BLOCKED-AMBIGUOUS ─')
  }, paneProps(90))
})

// The contract's example is an architect, but only a coder or a test specialist
// under a lead can be superseded; the coder is the attempt used here.
test('B-218 A superseded attempt shows superseded bottom-left after the type', async ($, on) => {
  const h = harness($, on)
  await start($)
  const cl = await lead($, h, 'cl-1', 'coding-lead')
  await spawn($, h, 'a-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S2: Add dot to border' })
  await report($, 'a-1', 'coder', 'completed', 'first pass')
  await spawn($, h, 'a-2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S2: Add dot to border' })
  h.agents = [
    cl,
    info('a-1', { parentId: 'cl-1', description: 'S2: Add dot to border', status: 'completed' }),
    info('a-2', { parentId: 'cl-1', description: 'S2: Add dot to border' }),
  ]

  await eachSurface($, (tree, surface) => {
    expectStarts(`(${surface})`, bottomOf(cardOf(tree, 'a-1')), '╰─ coder · superseded ─')
  }, paneProps(96))
})

test('B-218 A failed status is coloured error and the type is uncoloured', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'Design cards' })
  await report($, 'arch-1', 'architect', 'failed', 'boom')

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'arch-1')
    expectStarts(at, bottomOf(card), '╰─ architect · failed ─')

    const rows = cellsOf(card)
    const bottom = rows[rows.length - 1] ?? []
    expect(`${at} failed colours = ${cellsOfPart(at, bottom, 'failed').map(c => c.color).join(',')}`)
      .toBe(`${at} failed colours = error,error,error,error,error,error`)
    expect(`${at} type colours = ${cellsOfPart(at, bottom, 'architect').map(c => c.color ?? '-').join(',')}`)
      .toBe(`${at} type colours = -,-,-,-,-,-,-,-,-`)
    expect(`${at} separator colours = ${cellsOfPart(at, bottom, ' · ').map(c => c.color ?? '-').join(',')}`)
      .toBe(`${at} separator colours = -,-,-`)
  }, paneProps(90))
})

// Scenario: A role status shortens before the type drops                   (B-219)
test('B-219 A role status shortens before the type drops', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await report($, 'tl-1', 'test-lead', 'completed', 'TEST-STATUS: GAPS\nT3 has no observable output')

  // A 30 column card: "test-lead · TEST-STATUS: GAPS" (29) does not fit beside
  // the border, "test-lead · GAPS" (16) does.
  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const bottom = bottomOf(cardOf(tree, 'tl-1'))
    expectStarts(at, bottom, '╰─ test-lead · GAPS ─')
    expect(`${at} border has "TEST-STATUS" = ${bottom.includes('TEST-STATUS')}`).toBe(`${at} border has "TEST-STATUS" = false`)
    expect(`${at} border width = ${Array.from(bottom).length}`).toBe(`${at} border width = 30`)
  }, paneProps(30 + LANE))
})

// Scenario: A worktree card                                               (B-221)
test('B-221 A worktree card puts the ref on the top border and the description on line 2', async ($, on) => {
  const h = harness($, on)
  withBranches(h)
  h.agents = [info('wt-1', { description: 'Add dot to border', cwd: '/repo-wt/src' })]
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'wt-1')
    const lines = linesOf(card)
    expect(`${at} ${lines[0]}`).toBe(`${at} ╭════════════════ coder · feat/x ════════════════╮`)
    expect(`${at} ${lines[1]}`).toBe(`${at} │ Add dot to border                              │`)
    expect(`${at} card lines = ${lines.length}`).toBe(`${at} card lines = 5`)

    const top = cellsOf(card)[0] ?? []
    expect(`${at} ref dimmed = ${cellsOfPart(at, top, ' · feat/x').every(c => c.dim)}`).toBe(`${at} ref dimmed = true`)
    expect(`${at} type dimmed = ${cellsOfPart(at, top, 'coder').some(c => c.dim)}`).toBe(`${at} type dimmed = false`)
  }, TOP_50)
})

// Scenario: The Boss card with a branch                                   (B-222)
test('B-222 The Boss card with a branch is exactly two lines at 50 columns', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  h.mainModel = OPUS
  withBranches(h, 'feat/x')
  await start($)
  await step($, h, { effort: 'high' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const boss = bossOf(tree)
    expect(linesOf(boss).map(line => `${at} ${line}`)).toEqual([
      '╭──────────────── Boss · feat/x ─────────────────╮',
      '╰─ boss · idle ──────────────── opus 5.5 · high ─╯',
    ].map(line => `${at} ${line}`))

    const top = cellsOf(boss)[0] ?? []
    expect(`${at} branch dimmed = ${cellsOfPart(at, top, ' · feat/x').every(c => c.dim)}`).toBe(`${at} branch dimmed = true`)
  }, paneProps(50))
})

// Scenario: The Boss card with no agent type and no model                 (B-223)
test('B-223 A Boss card with no agent type and no model has the status and the effort alone', async ($, on) => {
  const h = harness($, on)
  await start($)
  await step($, h, { effort: 'high' })

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const bottom = bottomOf(bossOf(tree))
    expectStarts(at, bottom, '╰─ idle ─')
    expectEnds(at, bottom, ' high ─╯')
    expect(`${at} border has "effort" = ${bottom.includes('effort')}`).toBe(`${at} border has "effort" = false`)
    expect(`${at} border has "boss" = ${bottom.includes('boss')}`).toBe(`${at} border has "boss" = false`)
  }, paneProps(50))
})

// Scenario: The fallback card is unchanged                                (B-224)
test('B-224 The fallback card keeps its first row and its description row', async ($, on) => {
  const h = harness($, on)
  await start($)
  const cl = await lead($, h, 'cl-1', 'coding-lead')
  await spawn($, h, 'a-1', { subagentType: 'coder', parentAgentId: 'cl-1', name: 'Résumé', description: 'S2: Add dot to border \u{1F600}' })
  h.agents = [
    cl,
    info('a-1', {
      name: 'Résumé',
      parentId: 'cl-1',
      description: 'S2: Add dot to border \u{1F600}',
      model: SONNET,
      ...ran('high', SONNET),
    }),
  ]

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expect(`${at} borderStyle = ${card.props?.borderStyle}`).toBe(`${at} borderStyle = round`)
    const rows = fallbackRows(card)
    expect(`${at} ${rows[0]}`).toBe(`${at} Résumé · coder · #1 · running · sonnet 5.5 · high`)
    expect(`${at} ${rows[1]}`).toBe(`${at} S2 · Add dot to border 😀`)
    expect(`${at} row 2 has "#1" = ${(rows[1] ?? '').includes('#1')}`).toBe(`${at} row 2 has "#1" = false`)
  }, paneProps(70))
})

// Scenario: Structure holds                                               (B-225)
test('B-225 Every node card has five lines and its gutter has five', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'Design cards', prompt: 'Plan the cards' })
  const cl = await lead($, h, 'cl-1', 'coding-lead')
  await spawn($, h, 'a-1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S2: Add dot to border',
    prompt: 'Implement slice S2: move the type and status to the bottom border and then keep going for a long time',
  })
  await spawn($, h, 'a-2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: Short', prompt: 'go' })
  await report($, 'a-2', 'coder', 'completed', 'Wrote\nthree\nlines')
  h.agents = [
    info('arch-1', { type: 'architect', description: 'Design cards' }),
    cl,
    info('a-1', { parentId: 'cl-1', description: 'S2: Add dot to border', model: SONNET, ...ran('high', SONNET) }),
    info('a-2', { parentId: 'cl-1', description: 'S3: Short', status: 'completed' }),
  ]

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    for (const id of ['arch-1', 'cl-1', 'a-1', 'a-2']) {
      expect(`${at} ${id} card lines = ${linesOf(cardOf(tree, id)).length}`).toBe(`${at} ${id} card lines = 5`)
    }
    // A leaf card's gutter is as tall as the card; the lead's holds its two coders.
    for (const id of ['arch-1', 'a-1', 'a-2']) {
      expect(`${at} ${id} gutter lines = ${linesOf(gutterOf(tree, id)).length}`).toBe(`${at} ${id} gutter lines = 5`)
    }
    expect(`${at} cl-1 gutter lines = ${linesOf(gutterOf(tree, 'cl-1')).length}`).toBe(`${at} cl-1 gutter lines = 15`)
  }, paneProps(60))
})

test('B-225 An expiring card\'s bottom text is inside its dimmed text', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  h.agents = [info('a-1', { type: 'architect', model: SONNET, ...ran('high', SONNET) })]
  await start($)
  await report($, 'a-1', 'architect', 'completed', 'done')
  h.agents = []

  // The card finished at T and lives 10 s; its last 2 s blink in 500 ms halves,
  // and 8.6 s in the card is in a dim half.
  await clock.advance(8600)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    const bottom = bottomOf(card)
    expectStarts(at, bottom, '╰─ architect · completed ─')
    expectEnds(at, bottom, ' sonnet 5.5 · high ─╯')

    const rows = cellsOf(card)
    const last = rows[rows.length - 1] ?? []
    expect(`${at} bottom row dimmed = ${last.every(c => c.dim)}`).toBe(`${at} bottom row dimmed = true`)
  }, paneProps(60))
})

test('B-225 An arriving report flashes the left border of rows 3 and 4', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T - 5000 })
  h.files = {
    [`${AGENT_FILE_AT}/architect.md`]: agentFile('architect', 'blue'),
    [`${AGENT_FILE_AT}/coder.md`]: agentFile('coder', 'green'),
  }
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', description: 'Design cards' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'a-1', description: 'fix' })
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal', NESTED_50)

  // The report of c-1 travels up to a-1, whose card flashes in c-1's colour.
  await report($, 'c-1', 'coder', 'completed', 'done')
  for (let i = 0; i < 6; i += 1) {
    await ui.advance(50)
    await clock.advance(50)
  }

  const card = cardOf(await ui.drawn(), 'a-1')
  const edges = cellsOf(card).map(row => row[0]?.color ?? '-')
  expect(`left borders = ${edges.join(' ')}`).toBe(`left borders = ${[BLUE, BLUE, GREEN, GREEN, BLUE].join(' ')}`)
  await ui.unmount()
})
