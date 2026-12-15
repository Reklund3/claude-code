// Characterization tests for the two card paths of hooks/register.tsx: the Boss
// card (`renderAgentCard`) and the nested agent card (`renderNodeCard`). They
// draw a card on the monospaced grid or, when it does not fit, as a bordered
// fallback Box, each with its own code. These tests pin today's output so a
// change that unifies the two paths can be shown to change nothing. They pass
// on the code as it stands; where the two paths disagree, the comment on the
// test says which path does what, and each is pinned as it is.
//
// Snapshot matcher: the test kit (`claude-code/testing`, the `Matchers` type in
// .claude-plugin/types/claude-code/index.d.ts) has none. It offers no
// toMatchSnapshot and no toMatchInlineSnapshot. Had it one, this file would not
// use it: every expected line and prop below is written out.
//
// Runner: `claude plugin test mods/flow-viewer` (not bun; package.json holds only
// typescript). This file imports nothing of the mod; it drives the real pane
// through `register` with doubles beneath it, as hooks/model-cards.test.tsx does.
//
// Tests:
//   CC-01 Boss fallback structure: the Box holds one Text (wrap truncate-end)
//         whose children are the runs (CC-01b: a "ran" level is not dimmed;
//         CC-01c: the " · " before the message; CC-01d: a "set" level is dimmed)
//   B-262 Boss fallback row is one Text with wrap truncate-end; its text at
//         widths 96, 45, 40, 23 and 8
//   B-263 the runs inside that one Text, in order, with their props
//   B-264 a report cut at 120 code points (ending with U+2026) stays on the grid;
//         any other disallowed character still falls back (rows 1-5)
//   CC-02 Boss at 9 and 10 columns is on the grid; at 8 it falls back
//   CC-03 Boss with an empty report
//   CC-04 Boss with a CJK report (D2: falls back to the bordered box;
//         CC-04b an emoji report, CC-04c an ASCII report stays on the grid)
//   CC-05 Boss message bar during an arrival flash
//   CC-06 Nested node fallback: model without effort; expiring and live dimming
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, cardLine, drawPane, eachSurface, elems, findKey, paneProps, start, textOf } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000
const HAIKU = 'claude-haiku-5-5'
const SONNET = 'claude-sonnet-5-5'
const BLUE = 'blue_FOR_SUBAGENTS_ONLY'

// The hooks beneath the mod. `files` are the agent files the engine can read,
// keyed by path suffix; `options.branch` set makes the session a Git copy on
// that branch.
function harness($: any, on: any, options: { branch?: string } = {}) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'a-1' } as any
  h.files = {} as Record<string, string>
  h.stepCount = 0
  h.stepResult = undefined as any

  on('ui.status', () => ({ value: undefined }))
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
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })
  if (options.branch !== undefined) {
    on('vcs.list', async () => [{ path: '/repo', vcs: 'git' }])
    on('vcs.detect', async () => ({
      vcs: 'git',
      root: '/repo',
      mainRoot: null,
      revision: '9f8e7d6c5b4a3210',
      branch: options.branch,
      defaultBranch: 'main',
      remote: null,
    }))
  }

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

// The main loop spawns `agentId` (a child of the Boss card).
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, status: string, text: string) {
  return $.agent.report({ agentId, subagentType: 'architect', provider: PROVIDER, status, text })
}

// One main-loop model request (the kit's stream has no `.result`, so it is read
// to its end); `effort` becomes the Boss card's "ran" level ("high").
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

// A report from a top-level agent is the Boss card's message.
async function bossMessage($: any, h: any, text: string) {
  await spawn($, h, 'a-1')
  await report($, 'a-1', 'completed', text)
}

// Draws the pane once on the terminal surface and hands back the tree.
async function drawTree($: any, columns: number) {
  const ui = await drawPane($, 'terminal', paneProps(columns))
  const tree = await ui.drawn()
  await ui.unmount()

  return tree
}

// The drawn node, or a readable failure naming what was not drawn.
function must(node: any, what: string): any {
  expect(`${what} drawn = ${node !== undefined}`).toBe(`${what} drawn = true`)

  return node
}

const bossOf = (tree: any) => must(findKey(tree, 'root-agent'), 'the Box keyed "root-agent"')
const cardOf = (tree: any, id: string) => must(findKey(tree, `card-${id}`), `the Box keyed "card-${id}"`)
const linesOf = (node: any): string[] => textOf(node).split('\n')
// A drawn node's props; a node drawn with none reads as {}.
const propsOf = (node: any): any => node.props ?? {}

// Every drawn Text whose only child is exactly `text`, in document order.
function textsOf(node: any, text: string, out: any[] = []): any[] {
  if (node === null || typeof node !== 'object') return out
  const kids: any[] = Array.isArray(node.children) ? node.children : []
  if (node.type === 'Text' && kids.length === 1 && kids[0] === text) out.push(node)
  for (const kid of kids) textsOf(kid, text, out)

  return out
}

// Scenario: The Boss card falls back to a bordered Box and draws its parts as
// Texts in a fixed order.
//
// Part 1: the Boss's level label is "set xhigh" (the configured effort of
// boss.md, nothing has run). A "set" label and a fallback with room for its text cannot
// meet today: the effort file is read only for an ASCII agent type
// (register.tsx roleEffort), and an ASCII name is cell text, so the Boss falls
// back only by narrowness (8 columns), where no segment fits. What is pinned:
// the level Text is drawn, empty. At 30 columns the same session's grid card
// shows the label is "set xhigh". The dimming of a "set" level in the fallback
// (dimColor true) is pinned in CC-01d, which reaches a fallback with room
// through D2 (an emoji message); it is a separate row so that its failure does
// not hide Part 2 below.
//
// Part 2: the fallback with every part. It is reached through a name that is not
// cell text but is "established" ('·' is established), so the branch suffix can
// be drawn: the session's agent type becomes "Bo·ss" and a step has run, so the
// label is "ran". The Boss fallback never sets borderDimColor; the nested
// fallback does (see CC-06). A "ran" level is not dimmed (CC-01b).
//
// D4 (changed here): a separator " · " goes between the status/level and the
// message. The coder has not fixed whether the separator is its own Text or is
// the prefix of the message Text, so the message part is asserted on the full
// flattened text and on the kids after the level taken together.
//
// Fix A (B-262, B-263): the fallback Box holds exactly one Text with
// wrap 'truncate-end'; the parts are that Text's nested Text runs (the name
// bold, the status, the branch dim, the model, the level, the message), and the
// runs carry no wrap prop.
test('CC-01 Boss fallback structure: row Box, round border, Texts in order, " · " before the message', async ($, on) => {
  const h = harness($, on, { branch: 'feat/x' })
  h.mainModel = HAIKU
  h.files['/repo/.claude/agents/boss.md'] = '---\nname: boss\ndescription: Orchestrator\neffort: xhigh\n---\nYou are the Boss.\n'
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })

  // Part 1: a "set" label.
  const grid = linesOf(bossOf(await drawTree($, 30)))
  expect(grid[grid.length - 1]).toBe('╰─ boss · idle ── set xhigh ─╯')
  const narrow = bossOf(await drawTree($, 8))
  expect(narrow.props.borderStyle).toBe('round')
  // Fix A: the Box holds one Text (wrap truncate-end) whose children are the runs.
  expect(elems(narrow)).toHaveLength(1)
  expect(propsOf(elems(narrow)[0])).toEqual({ wrap: 'truncate-end' })
  const narrowKids = elems(elems(narrow)[0])
  expect(narrowKids).toHaveLength(3)
  expect(textOf(narrowKids[0])).toBe('Boss')
  expect(propsOf(narrowKids[0])).toEqual({ bold: true })
  expect(textOf(narrowKids[1])).toBe(' idle')
  expect(textOf(narrowKids[2])).toBe('')
  expect(propsOf(narrowKids[2])).toEqual({})
  expect(propsOf(narrowKids[2]).dimColor).toBeUndefined()

  // Part 2: every part.
  await $.classic.SessionStart({ source: 'startup', agent_type: 'Bo·ss' })
  await bossMessage($, h, 'done text')
  await step($, h, { effort: 'high' })
  const boss = bossOf(await drawTree($, 80))
  expect(boss.props.flexDirection).toBe('row')
  expect(boss.props.borderStyle).toBe('round')
  expect(boss.props.borderColor).toBe('subtle')
  expect(boss.props.mono).toBeUndefined()
  // The Boss fallback sets no borderDimColor (the nested fallback does).
  expect(boss.props.borderDimColor).toBeUndefined()

  // Fix A: one Text (wrap truncate-end) holds every run.
  expect(elems(boss)).toHaveLength(1)
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  const kids = elems(elems(boss)[0])
  kids.forEach((kid: any) => expect(kid.type).toBe('Text'))
  // D4 (changed): the whole row reads with " · " before the message.
  expect(textOf(boss)).toBe('Bo·ss idle · feat/x · haiku 5.5 · high · done text')
  // 1. the name, bold.
  expect(textOf(kids[0])).toBe('Bo·ss')
  expect(propsOf(kids[0])).toEqual({ bold: true })
  // 2. the status, a text with no props.
  expect(textOf(kids[1])).toBe(' idle')
  expect(propsOf(kids[1])).toEqual({})
  // 3. the branch suffix, dim.
  expect(textOf(kids[2])).toBe(' · feat/x')
  expect(propsOf(kids[2])).toEqual({ dimColor: true })
  // 4. the model, a text with no props.
  expect(textOf(kids[3])).toBe(' · haiku 5.5')
  expect(propsOf(kids[3])).toEqual({})
  // 5. the level, a text with no props: no dimColor.
  expect(textOf(kids[4])).toBe(' · high')
  expect(propsOf(kids[4])).toEqual({})
  expect(propsOf(kids[4]).dimColor).toBeUndefined()
  // 6. D4 (changed): the separator and the message, as one Text or as two. Either
  // way the kids after the level read " · done text" and the last one is the
  // message, truncated at the end.
  expect(kids.length).toBeGreaterThanOrEqual(6)
  expect(kids.slice(5).map((kid: any) => textOf(kid)).join('')).toBe(' · done text')
  const last = kids[kids.length - 1]
  expect(textOf(last).endsWith('done text')).toBe(true)
  // The wrap prop moved to the one outer Text (Fix A); the run itself has none.
  expect(propsOf(last)).toEqual({})

  // Narrow: at 26 columns the branch suffix and the model are dropped; the
  // level and the message stay, in order.
  const squeezed = bossOf(await drawTree($, 26))
  expect(squeezed.props.borderStyle).toBe('round')
  expect(textOf(squeezed)).toBe('Bo·ss idle · high · done text')
  expect(elems(elems(squeezed)[0]).map(textOf)).toEqual(['Bo·ss', ' idle', ' · high', ' · done text'])
})

// Scenario: A "ran" level in the Boss fallback is not dimmed (only a "set"
// level is; see CC-01d). Same setup as CC-01 Part 2.
test('CC-01b Boss fallback with a "ran" effort draws it without dimColor', async ($, on) => {
  const h = harness($, on, { branch: 'feat/x' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'Bo·ss' })
  await bossMessage($, h, 'done text')
  await step($, h, { effort: 'high' })

  const boss = bossOf(await drawTree($, 80))
  expect(boss.props.borderStyle).toBe('round')
  const efforts = textsOf(boss, ' · high')
  expect(efforts).toHaveLength(1)
  expect(propsOf(efforts[0]).dimColor === undefined || propsOf(efforts[0]).dimColor === false).toBe(true)
})

// Scenario: D4. A short message in the Boss fallback is set off from the status
// by " · " (and from the level, when one is shown).
test('CC-01c Boss fallback draws " · " between the status and a short message', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'Bo·ss' })
  await bossMessage($, h, 'done text')

  const boss = bossOf(await drawTree($, 60))
  expect(boss.props.borderStyle).toBe('round')
  expect(boss.props.mono).toBeUndefined()
  expect(textOf(boss)).toBe('Bo·ss idle · done text')
  expect(textOf(boss).endsWith(' · done text')).toBe(true)
})

// Scenario: D3, reached through D2. A "set" level in the Boss fallback is
// dimmed. A "set" label needs the effort file, which register.tsx roleEffort
// reads only for an ASCII agent type, and an ASCII Boss is on the grid unless
// narrow (8 columns, where no level segment fits). So the only route to a
// fallback with room for the label is D2: an ASCII agent type ('boss') with a
// message that is not cell text (an emoji) at 60 columns. This row is red until
// D2 is applied (the Boss is still drawn on the grid, where no Text reads
// " · set xhigh"), and it depends on D2.
test('CC-01d Boss fallback with a "set" effort draws it with dimColor true (depends on D2)', async ($, on) => {
  const h = harness($, on)
  h.mainModel = HAIKU
  h.files['/repo/.claude/agents/boss.md'] = '---\nname: boss\ndescription: Orchestrator\neffort: xhigh\n---\nYou are the Boss.\n'
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, '\u{1F680} shipped')

  const boss = bossOf(await drawTree($, 60))
  const efforts = textsOf(boss, ' · set xhigh')
  expect(`effort Texts drawn = ${efforts.length}`).toBe('effort Texts drawn = 1')
  expect(propsOf(efforts[0]).dimColor).toBe(true)
})

// Fix A, B-262: the fallback Box holds one Text, wrap 'truncate-end', whose
// text is the row. Fixture F1: branch flow-viewer-mod, model haiku, level xhigh
// ran (one step), an emoji message (not cell text, so the Boss falls back).
// Each row is its own test; the structural checks come first.
const MSG = '\u{1F680} I inserted the comment at line 1 of /repo/hooks/agent-card.tsx'

test('B-262 row 1: width 96 draws one truncate-end Text with the whole row', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 96))
  expect(elems(boss)).toHaveLength(1)
  expect(elems(boss)[0].type).toBe('Text')
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  expect(textOf(elems(boss)[0])).toBe(`Boss idle · flow-viewer-mod · haiku 5.5 · xhigh · ${MSG}`)
})

test('B-262 row 2: width 45 draws one truncate-end Text with the branch shortened', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 45))
  expect(elems(boss)).toHaveLength(1)
  expect(elems(boss)[0].type).toBe('Text')
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  expect(textOf(elems(boss)[0])).toBe(`Boss idle · flow-viewe… · haiku 5.5 · xhigh · ${MSG}`)
})

test('B-262 row 3: width 40 draws one truncate-end Text without the branch', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 40))
  expect(elems(boss)).toHaveLength(1)
  expect(elems(boss)[0].type).toBe('Text')
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  expect(textOf(elems(boss)[0])).toBe(`Boss idle · haiku 5.5 · xhigh · ${MSG}`)
})

test('B-262 row 4: width 23 draws one truncate-end Text with the effort only', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 23))
  expect(elems(boss)).toHaveLength(1)
  expect(elems(boss)[0].type).toBe('Text')
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  expect(textOf(elems(boss)[0])).toBe(`Boss idle · xhigh · ${MSG}`)
})

test('B-262 row 5: width 8 draws one truncate-end Text with the status only', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 8))
  expect(elems(boss)).toHaveLength(1)
  expect(elems(boss)[0].type).toBe('Text')
  expect(propsOf(elems(boss)[0])).toEqual({ wrap: 'truncate-end' })
  expect(textOf(elems(boss)[0])).toBe(`Boss idle · ${MSG}`)
})

// Fix A, B-263: the runs inside that one Text, in order, with their props.
test('B-263 row 1: width 45 with a ran effort draws six runs inside the one Text', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)
  await step($, h, { effort: 'xhigh' })

  const boss = bossOf(await drawTree($, 45))
  expect(elems(boss)).toHaveLength(1)
  const kids = elems(elems(boss)[0])
  expect(kids.map(textOf)).toEqual(['Boss', ' idle', ' · flow-viewe…', ' · haiku 5.5', ' · xhigh', ` · ${MSG}`])
  expect(kids.map(propsOf)).toEqual([{ bold: true }, {}, { dimColor: true }, {}, {}, {}])
})

test('B-263 row 2: width 23 with a set effort draws four runs inside the one Text', async ($, on) => {
  const h = harness($, on, { branch: 'flow-viewer-mod' })
  h.mainModel = HAIKU
  h.files['/repo/.claude/agents/boss.md'] = '---\nname: boss\ndescription: Orchestrator\neffort: xhigh\n---\nYou are the Boss.\n'
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await bossMessage($, h, MSG)

  const boss = bossOf(await drawTree($, 23))
  expect(elems(boss)).toHaveLength(1)
  const kids = elems(elems(boss)[0])
  expect(kids.map(textOf)).toEqual(['Boss', ' idle', ' · set xhigh', ` · ${MSG}`])
  expect(kids.map(propsOf)).toEqual([{ bold: true }, {}, { dimColor: true }, {}])
})

// B-264: a top-level agent's report whose first line the snippet function cuts
// at 120 code points (ending with U+2026) keeps the Boss card on the grid; a
// report with any other disallowed character still falls back (D2). Each row is
// its own test; mono is asserted first so the first failure is the fallback.
test('B-264 row 1: width 96, a 121-character report is cut with U+2026 and stays on the grid', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'x'.repeat(121))

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.mono).toBe(true)
  expect(boss.props.borderStyle).toBeUndefined()
  expect(linesOf(boss)[1]).toBe(cardLine(`${'x'.repeat(91)}…`, 96))
})

test('B-264 row 2: width 40, a 121-character report is cut with U+2026 and stays on the grid', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'x'.repeat(121))

  const boss = bossOf(await drawTree($, 40))
  expect(boss.props.mono).toBe(true)
  expect(boss.props.borderStyle).toBeUndefined()
  expect(linesOf(boss)[1]).toBe(cardLine(`${'x'.repeat(35)}…`, 40))
})

test('B-264 row 3: width 96, a 120-character report is not cut and stays on the grid', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'x'.repeat(120))

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.mono).toBe(true)
  expect(linesOf(boss)[1]).toBe(cardLine(`${'x'.repeat(91)}…`, 96))
})

test('B-264 row 4: width 96, an emoji first in a long report still falls back to the bordered box', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, '\u{1F680}' + 'x'.repeat(130))

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.borderStyle).toBe('round')
})

test('B-264 row 5: width 96, a report with an ellipsis of its own ("wait… done") still falls back', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'wait… done')

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.borderStyle).toBe('round')
})

// B-285: the trailing U+2026 is exempt from the cell-text check only when the
// snippet function cut the report at 120 code points. A short report that ends
// with its own "…" is not exempt and falls back to the bordered box.
test('B-285 row 1: width 96, a short report ending in an ellipsis ("wait…") falls back to the bordered box', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'wait…')

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.borderStyle).toBe('round')
  expect(boss.props.mono).toBeUndefined()
})

test('B-285 row 2: width 96, a report cut by the snippet at 120 code points (ends in U+2026) stays on the grid', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'x'.repeat(200))

  const boss = bossOf(await drawTree($, 96))
  expect(boss.props.mono).toBe(true)
  expect(boss.props.borderStyle).toBeUndefined()
  expect(linesOf(boss)[1]).toBe(cardLine(`${'x'.repeat(91)}…`, 96))
})

// B-286: a Boss report with empty text, drawn in the fallback (8 columns), has
// no " · " separator after the status.
test('B-286 row 1: width 8, an empty report in the fallback draws no dangling " · "', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, '')

  const boss = bossOf(await drawTree($, 8))
  expect(boss.props.borderStyle).toBe('round')
  expect(textOf(boss)).toBe('Boss idle')
})

// Scenario: The Boss card is on the grid from 9 columns; at 8 it falls back.
// The test is the card's own: inside (columns - 2) < max(7, status length).
test('CC-02 Boss at 9 and 10 columns is drawn on the grid; at 8 it falls back', async ($, on) => {
  harness($, on)
  await start($)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) 9 columns`
    const boss = bossOf(tree)
    expect(`${at} ${JSON.stringify(linesOf(boss))}`).toBe(`${at} ${JSON.stringify(['╭─ Bos ─╮', '╰───────╯'])}`)
    expect(boss.props.mono).toBe(true)
    expect(boss.props.borderStyle).toBeUndefined()
  }, paneProps(9))

  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) 10 columns`
    const boss = bossOf(tree)
    expect(`${at} ${JSON.stringify(linesOf(boss))}`).toBe(`${at} ${JSON.stringify(['╭─ Boss ─╮', '╰────────╯'])}`)
    expect(boss.props.mono).toBe(true)
    expect(boss.props.borderStyle).toBeUndefined()
  }, paneProps(10))

  // Existing behaviour: at 8 columns the card is the bordered fallback.
  await eachSurface($, (tree, surface) => {
    const at = `(${surface}) 8 columns`
    const boss = bossOf(tree)
    expect(`${at} ${JSON.stringify(textOf(boss))}`).toBe(`${at} "Boss idle"`)
    expect(boss.props.borderStyle).toBe('round')
    expect(boss.props.mono).toBeUndefined()
  }, paneProps(8))
})

// Scenario: A report with no text still draws a message row on the grid.
test('CC-03 Boss with an empty report draws three lines, the middle one an empty box row', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, '')

  const lines = linesOf(bossOf(await drawTree($, 20)))
  expect(lines).toEqual([
    '╭────── Boss ──────╮',
    // "│", 18 spaces, "│" (the width is 20).
    '│                  │',
    '╰─ idle ───────────╯',
  ])
  expect(lines[1]).toBe(`│${' '.repeat(18)}│`)
})

// Scenario: A report with CJK characters (two terminal cells each) falls back to
// the bordered box. D2 (changed, now applied): renderAgentCard used to check only
// the name with isCellText, so a message that renderNodeCard sends to the
// fallback was drawn on the grid, padded by string length (8 characters + 8
// spaces, 24 cells in a 16-cell row). Now a message that is not cell text falls
// back to the bordered box, as the agent cards do.
test('CC-04 Boss with a CJK report falls back to the bordered box (D2)', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, '日本語のレポート')

  const boss = bossOf(await drawTree($, 20))
  // D2 (changed): the bordered box, not the mono grid.
  expect(boss.props.borderStyle).toBe('round')
  expect(boss.props.mono).toBeUndefined()
  expect(textOf(boss)).toBe('Boss idle · 日本語のレポート')
})

// Scenario: D2. An emoji message falls back the same way as CC-04.
test('CC-04b Boss with an emoji report falls back to the bordered box', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, '\u{1F680} shipped')

  const boss = bossOf(await drawTree($, 20))
  expect(boss.props.borderStyle).toBe('round')
  expect(boss.props.mono).toBeUndefined()
  expect(textOf(boss)).toBe('Boss idle · \u{1F680} shipped')
})

// Scenario: D2 leaves a plain ASCII message on the grid (passes before and
// after).
test('CC-04c Boss with an ASCII report stays on the grid', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'done text')

  const boss = bossOf(await drawTree($, 20))
  expect(boss.props.mono).toBe(true)
  expect(boss.props.borderStyle).toBeUndefined()
  expect(linesOf(boss)[1]).toBe(cardLine('done text', 20))
})

// Scenario: D2 with a message longer than the row. An ASCII message that does
// not fit stays on the grid and is cut with U+2026.
test('CC-04d Boss with a long ASCII report stays on the grid, cut to the row', async ($, on) => {
  const h = harness($, on)
  await start($)
  await bossMessage($, h, 'y'.repeat(60))

  const boss = bossOf(await drawTree($, 20))
  expect(boss.props.mono).toBe(true)
  expect(boss.props.borderStyle).toBeUndefined()
  expect(linesOf(boss)[1]).toBe(cardLine(`${'y'.repeat(15)}…`, 20))
})

// Scenario: A report arrives at the Boss; for the arrival flash (550 ms on the
// hook clock) the message bar takes the arrival colour, the sender's role colour
// (architect: blue). The card's border stays its own colour: only the left bar
// of the message row takes the flash; the right edge and the bottom border do not.
test('CC-05 Boss message bar takes the arrivalColor during an arrival flash', async ($, on) => {
  const h = harness($, on)
  h.files['/repo/.claude/agents/architect.md'] = '---\nname: architect\ncolor: blue\n---\nYou are architect.\n'
  const clock = mock.clock(on, { now: T - 5000 })
  await start($)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal', paneProps(30))

  // The report's packet flies up to the Boss for 150 ms: no message yet.
  await report($, 'a-1', 'completed', 'Done')
  expect(linesOf(bossOf(await ui.drawn()))).toHaveLength(2)

  // It arrives (three 50 ms frames, two more for margin); the hook clock has not
  // moved, so the flash is still on.
  for (let i = 0; i < 5; i += 1) await ui.advance(50)
  const boss = bossOf(await ui.drawn())
  await ui.unmount()

  expect(linesOf(boss)[1]).toBe(cardLine('Done', 30))
  const bars = textsOf(boss, '│ ')
  expect(bars).toHaveLength(1)
  expect(propsOf(bars[0]).color).toBe(BLUE)
  // The border colour is the Boss's own, not the arrival colour.
  const edges = textsOf(boss, ' │\n')
  expect(edges).toHaveLength(1)
  expect(propsOf(edges[0]).color).toBe('subtle')
  const bottomRight = textsOf(boss, ' ─────────────────────╯')
  expect(bottomRight).toHaveLength(1)
  expect(propsOf(bottomRight[0]).color).toBe('subtle')
})

// Scenario: The nested card falls back to a bordered column Box, drawing its
// parts as three truncated Texts. A card whose description has a character
// outside the cell set (an emoji) falls back at any width.
// Pinned for renderNodeCard: (a) the model is a bare string child of the first
// row (the Boss fallback wraps it in a Text); (b) an expiring card sets
// borderDimColor and dimColor on all three rows, and a card that is not
// expiring sets both to false (the Boss fallback never sets either).
test('CC-06 Nested node fallback: model ends the first row; expiring card dims, live card sets false', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  h.agents = [
    agentInfo('a-1', { name: 'Résumé', description: '\u{1F600}', model: SONNET }),
    agentInfo('a-2', { name: 'Résumé', description: '\u{1F600}' }),
  ]
  await start($)
  await spawn($, h, 'a-1', { name: 'Résumé', description: '\u{1F600}' })
  await spawn($, h, 'a-2', { name: 'Résumé', description: '\u{1F600}' })

  // (a) A model and no effort: the first row ends with " · sonnet 5.5".
  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const card = cardOf(tree, 'a-1')
    expect(card.props.flexDirection).toBe('column')
    expect(card.props.borderStyle).toBe('round')
    const rows = elems(card)
    expect(`${at} rows = ${rows.length}`).toBe(`${at} rows = 3`)
    expect(`${at} first row ${JSON.stringify(textOf(rows[0]))}`).toBe(`${at} first row "Résumé · architect · running · sonnet 5.5"`)
    expect(textOf(rows[0]).endsWith(' · sonnet 5.5')).toBe(true)
    expect(textOf(rows[0]).includes('effort')).toBe(false)
  }, paneProps(70))

  // (b) a-1 finishes at T and lives 10 s; 8.6 s in, it is in a dim half of its
  // last 2 s (as model-cards B-214 reaches it). a-2 keeps running.
  await report($, 'a-1', 'completed', 'done')
  await clock.advance(8600)

  await eachSurface($, (tree, surface) => {
    const at = `(${surface})`
    const expiring = cardOf(tree, 'a-1')
    expect(`${at} a-1 borderDimColor = ${expiring.props.borderDimColor}`).toBe(`${at} a-1 borderDimColor = true`)
    const dimmedRows = elems(expiring)
    expect(`${at} a-1 rows = ${dimmedRows.length}`).toBe(`${at} a-1 rows = 3`)
    dimmedRows.forEach((row: any, index: number) => {
      expect(`${at} a-1 row ${index} dimColor = ${row.props.dimColor}`).toBe(`${at} a-1 row ${index} dimColor = true`)
    })

    const live = cardOf(tree, 'a-2')
    // false, not an absent prop.
    expect(`${at} a-2 borderDimColor = ${live.props.borderDimColor}`).toBe(`${at} a-2 borderDimColor = false`)
    const liveRows = elems(live)
    expect(`${at} a-2 rows = ${liveRows.length}`).toBe(`${at} a-2 rows = 3`)
    liveRows.forEach((row: any, index: number) => {
      expect(`${at} a-2 row ${index} dimColor = ${row.props.dimColor}`).toBe(`${at} a-2 row ${index} dimColor = false`)
    })
  }, paneProps(60))
})
