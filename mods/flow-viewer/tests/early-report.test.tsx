// Test for F-H3A (B-02): an agent.report that arrives while agent.spawn is still
// recording the agent is deferred, then replayed once the spawn bookkeeping is done.
//
// The race: agent.spawn awaits `next(e)`, then reads `$.clock.now()` and writes the
// pipeline graph and the card. A report for the same agent that is dispatched in that
// window is handled before the graph holds the agent's role, so its STATUS: line, its
// BLOCKED: lines and its card status are lost (the spawn then writes the card back to
// `running`).
//
// The kit does allow the re-entrant dispatch: a `clock.*` handler registered before
// `mock.clock` sits beneath the mod and may `await $.agent.report(...)` itself. The
// stub arms only after the `agent.spawn` stub has answered, so the one read it hooks
// is the mod's own `$.clock.now()` right after `await next(e)` in its spawn handler.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, cardLine, eachSurface, findKey, paneProps, start, textOf } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

const REPORT = ['TEST-STATUS: BLOCKED', 'BLOCKED: T2 - same error x2', 'Details follow.'].join('\n')

function world($: any, on: any) {
  const h = baseHarness($, on)
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  // Set once the agent.spawn stub has answered: the mod is past `await next(e)`.
  h.spawnAnswered = false
  // When set, the next clock.now after the spawn stub answered dispatches this
  // report (once) for the spawning agent, and `h.early` receives its answer.
  h.inject = undefined as any
  h.early = undefined as any
  h.injected = 0

  // First registered, so outermost beneath the mod: it sees every clock.now and
  // passes it on to the mocked clock below it.
  on('clock.*', async (_: any, e: any, next: any) => {
    if (next.event === 'clock.now' && h.inject !== undefined && h.spawnAnswered) {
      const input = h.inject
      h.inject = undefined
      h.injected += 1
      h.early = await $.agent.report(input)
    }

    return next(e)
  })
  mock.clock(on, { now: T })

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: [] }))
  on('agent.spawn', () => {
    h.spawnAnswered = true
    return h.spawnAnswer
  })
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'TaskCreate') {
      return {
        ref: 1,
        text: 'Created task #1',
        result: { task: { id: '1', subject: e.subject, description: e.description ?? '' } },
      }
    }

    return { ref: 0, text: 'ok', result: {} }
  })

  return h
}

async function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }
  h.spawnAnswered = false
  const result = await $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
  h.spawnAnswered = false

  return result
}

function report($: any, agentId: string, status: string, text: string, over: any = {}) {
  return $.agent.report({ agentId, subagentType: 'coder', provider: PROVIDER, status, text, ...over })
}

function taskCreate($: any, subject: string) {
  return $.tool.call({ tool: 'TaskCreate', subject, description: 'track run' } as any)
}

test('B-02 F-H3A A report dispatched while the spawn is being recorded is replayed with its STATUS, BLOCKED and completed card', async ($, on) => {
  const h = world($, on)
  await start($)

  // The first test-lead runs slice T2 and fails it; the replacement lead tl-2 on the
  // same plan slug shares the role and the slice.
  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-1"')
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T2: parser' })
  await report($, 'tw-1', 'failed', 'err', { subagentType: 'test-writer' })
  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-2"')

  // tl-2 reports in the window between the spawn answer and the mod's bookkeeping.
  h.inject = {
    agentId: 'tl-2',
    subagentType: 'test-lead',
    provider: PROVIDER,
    status: 'completed',
    text: REPORT,
  }
  await spawn($, h, 'tl-2', { subagentType: 'test-lead', description: 're-test', name: 'tl-2' })

  // The re-entrant dispatch happened, once, and the reporter got the engine answer.
  expect(h.injected).toBe(1)
  expect(h.early).toEqual({ text: REPORT })

  await eachSurface($, tree => {
    // The role row shows the report's STATUS line.
    expect(textOf(findKey(tree, 'role-/r|flow-viewer|test-lead'))).toContain('TEST-STATUS: BLOCKED')
    // The slice shows BLOCKED.
    expect(textOf(findKey(tree, 'slice-/r|flow-viewer|test-lead|T2'))).toContain('slice T2 · BLOCKED')
    // The card is no longer running and carries the report message. A test-lead
    // card shows the role status line where other cards show `completed`.
    const card = textOf(findKey(tree, 'card-tl-2'))
    expect(card).not.toContain('running')
    expect(card).toContain('◀ TEST-STATUS: BLOCKED')
  }, paneProps(60))
})

test('B-02 F-H3A A report that arrives after the spawn finished is handled as before', async ($, on) => {
  const h = world($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-1"')
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T2: parser' })
  await report($, 'tw-1', 'failed', 'err', { subagentType: 'test-writer' })
  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-2"')
  await spawn($, h, 'tl-2', { subagentType: 'test-lead', description: 're-test', name: 'tl-2' })
  const answer = await report($, 'tl-2', 'completed', REPORT, { subagentType: 'test-lead' })

  expect(answer).toEqual({ text: REPORT })
  expect(h.injected).toBe(0)

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-/r|flow-viewer|test-lead'))).toContain('TEST-STATUS: BLOCKED')
    expect(textOf(findKey(tree, 'slice-/r|flow-viewer|test-lead|T2'))).toContain('slice T2 · BLOCKED')
    expect(textOf(findKey(tree, 'card-tl-2'))).not.toContain('running')
    expect(textOf(findKey(tree, 'card-tl-2'))).toContain('◀ TEST-STATUS: BLOCKED')
  }, paneProps(60))
})

test('B-02 F-H3A A specialist reported early shows a completed card with the report message', async ($, on) => {
  const h = world($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })

  h.inject = { agentId: 'c-1', subagentType: 'coder', parentAgentId: 'cl-1', provider: PROVIDER, status: 'completed', text: 'all done' }
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })
  expect(h.injected).toBe(1)
  expect(h.early).toEqual({ text: 'all done' })

  await eachSurface($, tree => {
    const lines = textOf(findKey(tree, 'card-c-1')).split('\n')
    expect(lines[1]).toBe(cardLine('S3 · #1 · parse header', 36))
    expect(lines[4]).toContain('coder · completed')
    expect(textOf(findKey(tree, 'card-c-1'))).toContain('◀ all done')
    expect(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S3')).toBeUndefined()
  })
})
