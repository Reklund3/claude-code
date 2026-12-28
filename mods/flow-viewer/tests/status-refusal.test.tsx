// Regression guard for F-L2 (B-05, revised): no code change. register.tsx does
// not wrap showStatus or command.register, and these tests pass today.
//
// Facts the tests rest on:
//   - `$.ui.status` is `(text) => void`; the engine drops a failed status call
//     and runs the hooks beneath (index.d.ts), so the mod's `showStatus` does not
//     reject whatever the status stub answers. The `statusDeny` flag below
//     therefore does nothing to the mod; test 1 does not claim a refusal was
//     simulated, only that the start behaves as it should with the stub set so.
//   - a main advisor marker is the `advisor-main` row the pane draws after an
//     advisor call in a main-loop step; /clear resets it (register.tsx:914).
import { expect, test } from 'claude-code/testing'
import { COMMAND, baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'

const WIDE = paneProps(120)

function harness($: any, on: any) {
  const h: any = baseHarness($, on)
  // Main is boss, as in the advisor tests, so an advisor call in a main-loop
  // step shows as a main marker.
  h.agentType = 'boss'
  // The status stub answers `{ deny }` when set (as register.test.tsx's does).
  h.statusDeny = false
  h.stepCount = 0

  on('ui.status', (_: any, e: any) => {
    if (h.statusDeny) return { deny: 'the status line is unavailable' }
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('agent.list', () => ({ value: [] }))
  on('agent.spawn', () => ({ model: 'test-model', agentId: 'bg-1' }))
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.load', () => ({ skip: 'the conversation stays as it was' }))
  on('turn.step', async function* (_: any) {
    return h.stepResult
  })

  return h
}

// One main-loop model request that made one advisor call.
async function advisorStep($: any, h: any, id: string) {
  const index = h.stepCount
  h.stepCount += 1
  h.stepResult = {
    turnId: 't-1',
    index,
    answer: '',
    toolUses: [],
    serverToolUses: [{ id, name: 'advisor', input: {}, startedAt: 1000, endedAt: 2000 }],
    stopReason: 'end_turn',
    usage: null,
  }
  const stream = $.turn.step({ turnId: 't-1', index, model: 'test-model', messageCount: 1 })
  for (;;) {
    const next = await stream.next()
    if (next.done) return
  }
}

// Scenario: The command registers when the status stub is set to refuse   (B-05, F-L2)
test('start registers the command when the status stub is set to refuse', async ($, on) => {
  const h = harness($, on)
  h.statusDeny = true

  await start($)

  expect(h.registers).toHaveLength(1)
  expect(h.registers[0]).toMatchObject({ name: COMMAND })
})

// Scenario: /clear removes the main advisor marker   (B-05, F-L2)
test('SessionStart clear removes the main advisor row', async ($, on) => {
  const h = harness($, on)
  await start($)
  await advisorStep($, h, 'adv-1')
  await eachSurface($, tree => {
    expect(findKey(tree, 'advisor-main')).toBeDefined()
    expect(textOf(tree)).toContain('advisor ·')
  }, WIDE)

  h.sessionId = '9d8c7b6a-0000-4000-8000-000000000000'
  await $.classic.SessionStart({ source: 'clear' })

  await eachSurface($, tree => {
    expect(findKey(tree, 'advisor-main')).toBeUndefined()
    expect(textOf(tree)).not.toContain('advisor ·')
  }, WIDE)
})
