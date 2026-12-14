// Tests for a SessionStart that a subagent raises.
//
// Bug: an architect subagent auto-compacted, and Claude Code fired SessionStart
// (source 'compact') inside it with `agent_id` set and `agent_type` 'architect'.
// The mod treated it as the main thread's: the root identity became 'architect'
// (the root card title read "Architect" instead of "Boss"), the status line said
// `agent architect`, and a clear / resume / fork source reset the advisor
// conversation.
//
// Intended: a SessionStart that carries `agent_id` comes from a subagent. It
// changes nothing about the root identity, the status line, or the advisor
// conversation. A SessionStart without `agent_id` behaves as before.
//
// Cases 1 and 2 are written before the fix and fail on their assertions today;
// the two controls pin the main-thread behavior the fix must keep.
//
// The harness and the advisor helpers are copied from boss-branch-card.test.tsx
// and advisor-markers.test.tsx: this file imports nothing from other tests.
import { expect, test } from 'claude-code/testing'
import { baseHarness, drawPane, eachSurface, findKey, paneProps, start, textOf } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const WIDE = paneProps(120)

const BLOCKED_LABEL = 'blocked-slice checkpoint (inferred)'
const DONE_LABEL = 'before-done checkpoint (inferred)'
const BLOCKED_REPORT = 'Summary\nBLOCKED: S3 - failed twice'

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agentType = 'boss'
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.stepChunks = [] as any[]
  h.stepResult = undefined as any
  h.stepCount = 0

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.load', () => ({ skip: 'the conversation stays as it was' }))
  on('turn.step', async function* (_: any, e: any) {
    for (const chunk of h.stepChunks) yield chunk

    return h.stepResult
  })

  return h
}

async function world($: any, on: any) {
  const h = harness($, on)
  await start($)

  return h
}

function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string, over: any = {}) {
  return $.agent.report({
    agentId,
    subagentType: 'coder',
    provider: PROVIDER,
    status,
    text,
    ...over,
  })
}

// Main dispatches the coding-lead and it hands back `text`.
async function leadReports($: any, h: any, text: string, agentId = 'cl-1') {
  await spawn($, h, agentId, { subagentType: 'coding-lead', description: 'implement', name: agentId })
  await report($, agentId, 'completed', text, { subagentType: 'coding-lead' })
}

function adv(id: string, over: any = {}) {
  return { id, name: 'advisor', input: {}, startedAt: 1000, endedAt: 2000, ...over }
}

// One main-loop model request that lists `uses` as its advisor server tool uses.
async function step($: any, h: any, uses: any[]) {
  const index = h.stepCount
  h.stepCount += 1
  h.stepResult = {
    turnId: 't-1',
    index,
    answer: '',
    toolUses: [],
    serverToolUses: uses,
    stopReason: 'end_turn',
    usage: null,
  }
  const stream = $.turn.step({ turnId: 't-1', index, model: 'test-model', messageCount: 1 })
  for (;;) {
    const next = await stream.next()
    if (next.done) return
  }
}

// ---- Reading the drawn pane ----

const NOT_MAIN_NODE = /^(role|plan|slice|attempt|card|branch)-/

function mainText(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  if (typeof node.props?.key === 'string' && NOT_MAIN_NODE.test(node.props.key)) return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(mainText).join('')
}

const MARKER = /advisor(?: x\d+)? · (?:blocked-slice checkpoint \(inferred\)|before-done checkpoint \(inferred\)|unclassified)(?: · no result)?/g

// The advisor markers the pane shows for the main loop, in order.
function mainMarkers(tree: any): string[] {
  return mainText(tree).match(MARKER) ?? []
}

async function drawTree($: any, columns: number) {
  const ui = await drawPane($, 'terminal', paneProps(columns))
  const tree = await ui.drawn()
  await ui.unmount()

  return tree
}

// ---- Cases ----

test('A SessionStart from a subagent leaves the Boss card and the status line alone (Case 1)', async ($, on) => {
  const h = await world($, on)

  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  const before = await drawTree($, 50)
  expect(textOf(findKey(before, 'root-agent'))).toContain('Boss')

  // The architect subagent auto-compacts: its SessionStart carries agent_id.
  await $.classic.SessionStart({ source: 'compact', agent_id: 'a1', agent_type: 'architect' })

  const tree = await drawTree($, 50)
  const root = findKey(tree, 'root-agent')
  expect(root).toBeDefined()
  expect(textOf(root)).toContain('Boss')
  expect(textOf(root).toLowerCase()).not.toContain('architect')
  expect(h.lastStatus()).not.toContain('agent architect')
})

test('A resume raised by a subagent does not reset the advisor conversation (Case 2)', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // One main advisor marker exists before the subagent's SessionStart.
  await step($, h, [adv('adv-0')])
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)

  await $.classic.SessionStart({ source: 'resume', agent_id: 'a1', agent_type: 'architect' })

  // The marker survives, and the blocked-slice condition still classifies the next call.
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor x2 · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('Control: a main-thread compaction keeps the Boss title', async ($, on) => {
  await world($, on)

  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })
  await $.classic.SessionStart({ source: 'compact', agent_type: 'boss' })

  const tree = await drawTree($, 50)
  const root = findKey(tree, 'root-agent')
  expect(root).toBeDefined()
  expect(textOf(root)).toContain('Boss')
})

test('Control: a main-thread /clear still resets the advisor conversation', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  await $.classic.SessionStart({ source: 'clear' })

  // The blocked condition is gone; with a later architect dispatch finished, the call is before-done (B-113).
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    const markers = mainMarkers(tree)
    expect(markers).toEqual([`advisor · ${DONE_LABEL}`])
    expect(markers.join(' ')).not.toContain(BLOCKED_LABEL)
  }, WIDE)
})
