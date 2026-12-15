// Tests for bounding the Flow Viewer's stored history (B-251): a main-loop turn
// end prunes finished plans from the "pipeline" state and bounds the
// "droppedIds" state to the agents the listing names. Written before the
// implementation exists.
//
// The tests drive the real mod through the engine's own events (TaskCreate,
// agent.spawn, agent.report, turn.complete, session.start) and read what the mod
// writes to its own "pipeline" and "droppedIds" state keys (recorded beneath the
// mod with `state.set` hooks, as the advisor tests do for "advisor") and the
// drawn pane. The harness helpers are copied from hooks/hide-completed-params.test.tsx
// (that file is not edited).
//
// "plan i" (from B-247): TaskCreate `impl: /r | p<i> | coding-lead "cl-<i>"`;
// the lead "cl-<i>" spawned named; its coder "c-<i>" on "S1: work"; "c-<i>"
// reports completed "ok"; "cl-<i>" reports completed "Summary". A plan's key in
// `planOrder` is "/r|p<i>".
//
// Row labels: every Examples row is its own test, named `B-251 row <n>: ...`.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, start } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const MAIN_TURN = 'main-turn'
const T = 1_000_000

// ---- The pane harness (copied from hooks/hide-completed-params.test.tsx) ----

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.taskCounter = 0
  // Every value the mod writes to its "pipeline" and "droppedIds" keys, in order.
  h.pipelineWrites = [] as any[]
  h.droppedWrites = [] as any[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'TaskCreate') {
      h.taskCounter += 1
      return {
        ref: h.taskCounter,
        text: `Created task #${h.taskCounter}`,
        result: {
          task: {
            id: String(h.taskCounter),
            subject: e.subject,
            description: e.description ?? '',
          },
        },
      }
    }
    return { ref: 0, text: 'ok', result: {} }
  })
  on('state.set', { plugin: 'flow-viewer', key: 'pipeline' }, async (_: any, e: any, next: any) => {
    h.pipelineWrites.push(e.value)
    return next(e)
  })
  on('state.set', { plugin: 'flow-viewer', key: 'droppedIds' }, async (_: any, e: any, next: any) => {
    h.droppedWrites.push(e.value)
    return next(e)
  })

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

function taskCreate($: any, subject: string) {
  return $.tool.call({ tool: 'TaskCreate', subject, description: 'track run' } as any)
}

// The main loop's turn completes: a turn.complete with no agentId.
const mainEnd = ($: any) =>
  $.turn.complete({ answer: 'a', durationMs: 5, isAborted: false, turnId: MAIN_TURN, reason: 'answer' })

// An $.agent.list() entry with every field AgentInfo requires.
function agentInfo(id: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type: 'coder',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'work',
    startTime: 1,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...over,
  }
}

// ---- B-247 fixture: plan i, driven through the pane harness ----

async function drivePlan($: any, h: any, i: number, leadText = 'Summary') {
  await taskCreate($, `impl: /r | p${i} | coding-lead "cl-${i}"`)
  await spawn($, h, `cl-${i}`, { subagentType: 'coding-lead', description: 'implement', name: `cl-${i}` })
  await spawn($, h, `c-${i}`, { subagentType: 'coder', parentAgentId: `cl-${i}`, description: 'S1: work' })
  await report($, `c-${i}`, 'completed', 'ok')
  await report($, `cl-${i}`, 'completed', leadText, { subagentType: 'coding-lead' })
}

const planKeys = (...numbers: number[]) => numbers.map(i => `/r|p${i}`)
const last = (values: any[]) => values[values.length - 1]
const show = (what: string, value: unknown) => `${what} = ${JSON.stringify(value)}`

// ---- B-251 ----
// Scenario Outline: A main-loop turn end prunes finished history

test('B-251 row 1: plans 1-6 driven through the pane, listing [], a main-loop turn ends -> the last "pipeline" value has planOrder p3..p6', async ($, on) => {
  const h = harness($, on)
  await start($)
  for (let i = 1; i <= 6; i += 1) await drivePlan($, h, i)
  // Fixture: nothing pruned before the turn ends (spawn, report and TaskCreate do not prune).
  expect(show('planOrder before the turn ends', last(h.pipelineWrites)?.planOrder)).toBe(show('planOrder before the turn ends', planKeys(1, 2, 3, 4, 5, 6)))
  h.agents = []

  await mainEnd($)

  expect(show('planOrder', last(h.pipelineWrites)?.planOrder)).toBe(show('planOrder', planKeys(3, 4, 5, 6)))
})

test('B-251 row 2: as row 1, with "cl-1" reporting "BLOCKED: S1" -> planOrder is p1, p3..p6 and the pane still shows node "plan-/r|p1"', async ($, on) => {
  const h = harness($, on)
  await start($)
  await drivePlan($, h, 1, 'Summary\nBLOCKED: S1')
  for (let i = 2; i <= 6; i += 1) await drivePlan($, h, i)
  expect(show('planOrder before the turn ends', last(h.pipelineWrites)?.planOrder)).toBe(show('planOrder before the turn ends', planKeys(1, 2, 3, 4, 5, 6)))
  h.agents = []

  await mainEnd($)

  expect(show('planOrder', last(h.pipelineWrites)?.planOrder)).toBe(show('planOrder', planKeys(1, 3, 4, 5, 6)))
  await eachSurface($, (tree, surface) => {
    expect(show(`(${surface}) node plan-/r|p1 present`, findKey(tree, 'plan-/r|p1') !== undefined)).toBe(show(`(${surface}) node plan-/r|p1 present`, true))
  })
})

test('B-251 row 3: three general-purpose agents "bg-1".."bg-3" completed and expired, a main-loop turn ends with a listing naming only "bg-2" as completed -> the last "droppedIds" value is ["bg-2"], and after start the pane has no "card-bg-2"', { options: { finished_ttl_seconds: 1 } }, async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)
  for (const id of ['bg-1', 'bg-2', 'bg-3']) {
    await spawn($, h, id, { subagentType: 'general-purpose', description: 'background work' })
    await report($, id, 'completed', 'done', { subagentType: 'general-purpose' })
  }
  // The finished lifetime passes: the cards expire and their ids are recorded as dropped.
  await clock.advance(10_000)
  expect(show('droppedIds after expiry', [...new Set(last(h.droppedWrites) ?? [])].sort())).toBe(show('droppedIds after expiry', ['bg-1', 'bg-2', 'bg-3']))
  h.agents = [agentInfo('bg-2', { type: 'general-purpose', status: 'completed', taskStatus: 'completed' })]

  await mainEnd($)

  expect(show('droppedIds', last(h.droppedWrites))).toBe(show('droppedIds', ['bg-2']))

  await start($)

  await eachSurface($, (tree, surface) => {
    expect(show(`(${surface}) node card-bg-2 present`, findKey(tree, 'card-bg-2') !== undefined)).toBe(show(`(${surface}) node card-bg-2 present`, false))
  })
})
