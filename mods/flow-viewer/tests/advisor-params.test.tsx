// Input-space tests for the flow-viewer advisor markers, as Scenario Outline
// rows: B-95 (the main-loop reason follows the checkpoint rules: the
// blocked-slice rule first, then the before-done rule, else unclassified,
// including the held BLOCKED report that a later lead report from another agent
// does not replace while main has not spawned since), B-101 (no advisor entry,
// no marker), B-103 (a main loop that is not boss gets no inferred reason),
// B-107 (the marker color differs from every role color the pane draws), B-105
// (the mod reads and repairs its advisor key at session start), B-111 (a
// submission that is not a person prompt starts no request), B-112 (a
// conversation swap announced by classic.SessionStart resets the main loop's
// advisor state), B-118 (the viewer never alters a prompt, a refused swap or a
// session start) and B-120 (the registered session.load hook resets the advisor
// state on every bound swap). The tests run against the implemented behavior and
// are expected to pass.
//
// The harness and helpers come from hooks/harness.ts. This file does not import
// hooks/advisor.ts; it exercises that module through `register` from ./register,
// driving the mod through the events it hears, with doubles beneath it that stand
// for the engine. B-119 and B-144, the pure-function rows, live in
// advisor-units.test.tsx.
//   - turn.step: an async generator beneath the mod returns the step's result,
//     `{ serverToolUses?: [...] }`; a step carries `agentId` for a subagent's
//     loop and none for main.
//   - prompt.submit and session.load: beneath-the-mod answers the test sets.
//   - state.get and state.set of the mod's own "advisor" key (B-105): set is
//     recorded and passed on; get answers the value the row names at the version
//     from beneath, until the mod's first write of that key lands.
//   - "main is boss" is the session's agent type, `$.session.info().agentType`.
//   - the marker is read from the drawn pane as text: `advisor · <reason>` and,
//     after a second call, `advisor x<k> · <latest reason>`.
//
// Row labels: every Examples row is its own test, named `B-nn row <n>: <row>`,
// so a failing row names itself in the runner's output. The B-95 rows number
// the contract's rows from 1.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, elems, findKey, paneProps, start, textOf } from './harness'
import { register } from '../hooks/register'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const MAIN_TURN = 'main-turn'
const AGENT_FILE_AT = '/repo/.claude/agents'

const BLOCKED_SLICE = 'blocked-slice checkpoint (inferred)'
const BEFORE_DONE = 'before-done checkpoint (inferred)'
const UNCLASSIFIED = 'unclassified'

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own.
function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model' } as any
  h.files = {} as Record<string, string>
  h.root = '/repo'
  h.cwd = '/repo'
  // The next turn.step answers with this serverToolUses (undefined: no field).
  h.serverToolUses = undefined as any
  h.stepIndex = 0
  // What the engine answers prompt.submit and session.load with, per call; the
  // arguments that reached beneath the mod are recorded.
  h.promptAnswer = (e: any): any => ({ text: e.text, origin: e.origin })
  h.loadAnswer = (_e: any): any => ({ skip: 'refused beneath' })
  h.promptSeen = [] as any[]
  h.loadSeen = [] as any[]

  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))

  on('session.root', () => ({ value: h.root }))
  on('session.cwd', () => ({ value: h.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })

  // The model's response to a step, as the engine streamed it.
  on('turn.step', async function* (_: any, e: any) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null,
      ...(h.serverToolUses === undefined ? {} : { serverToolUses: h.serverToolUses }),
    }
  })
  on('prompt.submit', (_: any, e: any) => {
    h.promptSeen.push({ ...e })

    return h.promptAnswer(e)
  })
  // The kit has no core beneath the plugins to answer a session.load with an
  // `{ id }` (a stub's `{ id }` or `{ value: { id } }` is refused: "HooksError: no
  // implementation for session.load"; `mock.session` does not answer it either),
  // so beneath the mod a swap is only ever refused, with `{ skip }`.
  on('session.load', (_: any, e: any) => {
    h.loadSeen.push({ ...e })

    return h.loadAnswer(e)
  })

  return h
}

// ---- Driving the engine ----

const ADVISOR = [{ id: 'srv-1', name: 'advisor', input: {}, startedAt: 1, endedAt: 2 }]

// One model request, in the main loop (no agentId) or in a subagent's loop. It
// returns the step's result as the caller of `$.turn.step` receives it.
async function step($: any, h: any, serverToolUses: any, agentId?: string) {
  h.serverToolUses = serverToolUses
  const stream = $.turn.step({
    turnId: MAIN_TURN,
    index: h.stepIndex++,
    model: 'test-model',
    messageCount: 1,
    ...(agentId === undefined ? {} : { agentId }),
  })
  // The result is the generator's return value: `stream.result` reads
  // undefined in this kit once the stream is drained, so the stream is read with
  // a manual loop and the result taken from the done step.
  const chunks: any[] = []
  let it: any
  while (!(it = await stream.next()).done) chunks.push(it.value)
  const result = it.value

  return result
}

const advisorStep = ($: any, h: any, agentId?: string) => step($, h, ADVISOR, agentId)

// `agentId` is what the engine answers; `over` is the call's own fields.
function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, subagentType: string, status: string, text: string, over: any = {}) {
  return $.agent.report({ agentId, subagentType, provider: PROVIDER, status, text, ...over })
}

// Main spawns a lead, the lead's specialist works the slice and reports, and
// the lead reports `text` (the slice is known to the pane only when the
// specialist was dispatched under it).
async function leadReports(
  $: any,
  h: any,
  lead: 'coding-lead' | 'test-lead',
  leadId: string,
  text: string,
  options: { slice?: string; status?: string; spawnLead?: boolean } = {},
) {
  if (options.spawnLead !== false) await spawn($, h, leadId, { subagentType: lead, description: 'implement', name: leadId })
  if (options.slice !== undefined) {
    const child = `${leadId}-${options.slice}`
    const type = lead === 'coding-lead' ? 'coder' : 'test-writer'
    await spawn($, h, child, { subagentType: type, parentAgentId: leadId, description: `${options.slice}: work` })
    await report($, child, type, 'failed', 'could not finish', { parentAgentId: leadId })
  }
  await report($, leadId, lead, options.status ?? 'completed', text)
}

// ---- Reading the pane ----

// Every marker the pane draws, once each, as text.
const MARKER = /advisor(?: x\d+)? · (?:blocked-slice checkpoint \(inferred\)|before-done checkpoint \(inferred\)|unclassified)/g
const markersIn = (tree: any): string[] => [...new Set(textOf(tree).match(MARKER) ?? [])]

const show = (surface: string, what: string, value: unknown) => `(${surface}) ${what} = ${JSON.stringify(value)}`
const WIDE = paneProps(120)

// The pane draws exactly these markers, on each surface.
async function expectMarkers($: any, expected: string[]) {
  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'advisor markers', markersIn(tree))).toBe(show(surface, 'advisor markers', expected))
  }, WIDE)
}

const everyNode = (node: any, out: any[] = []): any[] => {
  if (node === null || typeof node !== 'object') return out
  out.push(node)
  for (const kid of elems(node)) everyNode(kid, out)

  return out
}

// ---- B-95 ----
// Scenario Outline: The main-loop reason follows the checkpoint rules
type Scene = ($: any, h: any) => Promise<void>

const architectReported = (text = 'STATUS: DESIGN\nthe design'): Scene => async ($, h) => {
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'architect', 'completed', text)
}
const topLevelReported = (id: string, type: string, text = 'done'): Scene => async ($, h) => {
  await spawn($, h, id, { subagentType: type, description: 'work' })
  await report($, id, type, 'completed', text)
}
const architectRunning: Scene = async ($, h) => {
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
}
const codingLeadBlocked = (text = 'BLOCKED: S3', slice: string | undefined = 'S3'): Scene => ($, h) =>
  leadReports($, h, 'coding-lead', 'cl-1', text, slice === undefined ? {} : { slice })

const B95_ROWS: { row: string; setup: Scene; label: string }[] = [
  { row: 'nothing was dispatched', setup: async () => {}, label: UNCLASSIFIED },
  { row: 'main dispatched docs and docs reported', setup: topLevelReported('d-1', 'docs', 'reference text'), label: UNCLASSIFIED },
  { row: 'main dispatched Explore and Explore reported', setup: topLevelReported('e-1', 'Explore', 'found it'), label: UNCLASSIFIED },
  { row: 'main dispatched a top-level coder and it reported', setup: topLevelReported('c-1', 'coder'), label: BEFORE_DONE },
  { row: 'main dispatched architect and it reported "STATUS: DESIGN"', setup: architectReported('STATUS: DESIGN'), label: BEFORE_DONE },
  { row: 'main dispatched architect and it is still running', setup: architectRunning, label: UNCLASSIFIED },
  {
    row: 'architect reported "STATUS: DESIGN\\nBLOCKED: S1" and nothing else ran',
    setup: architectReported('STATUS: DESIGN\nBLOCKED: S1'),
    label: BEFORE_DONE,
  },
  { row: 'coding-lead reported "BLOCKED: S3" and main has not spawned since', setup: codingLeadBlocked(), label: BLOCKED_SLICE },
  {
    row: 'coding-lead reported "BLOCKED: S99" naming no known slice, and main has not spawned since',
    setup: codingLeadBlocked('BLOCKED: S99', undefined),
    label: BLOCKED_SLICE,
  },
  {
    row: 'test-lead reported "TEST-STATUS: BLOCKED\\nBLOCKED: T2" and main has not spawned since',
    setup: ($, h) => leadReports($, h, 'test-lead', 'tl-1', 'TEST-STATUS: BLOCKED\nBLOCKED: T2', { slice: 'T2' }),
    label: BLOCKED_SLICE,
  },
  {
    row: 'coding-lead reported "BLOCKED: S3" while another top-level agent still runs, and main has not spawned since',
    setup: async ($, h) => {
      await architectRunning($, h)
      await codingLeadBlocked()($, h)
    },
    label: BLOCKED_SLICE,
  },
  { row: 'coding-lead reported "BLOCKED: S3" only inside a fenced block', setup: codingLeadBlocked('Notes:\n```\nBLOCKED: S3\n```\nall else fine'), label: BEFORE_DONE },
  {
    row: 'coding-lead reported "BLOCKED: S3", then main spawned architect, which is running',
    setup: async ($, h) => {
      await codingLeadBlocked()($, h)
      await architectRunning($, h)
    },
    label: UNCLASSIFIED,
  },
  {
    row: 'coding-lead reported "BLOCKED: S3", then main spawned architect, which reported',
    setup: async ($, h) => {
      await codingLeadBlocked()($, h)
      await architectReported()($, h)
    },
    label: BEFORE_DONE,
  },
  {
    row: 'coding-lead reported "BLOCKED: S3", then main resumed coding-lead "cl-1", which is running',
    setup: async ($, h) => {
      await codingLeadBlocked()($, h)
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1', resume: { agentId: 'cl-1' } })
    },
    label: UNCLASSIFIED,
  },
  {
    row: 'main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then test-lead reported "TEST-STATUS: READY"',
    setup: async ($, h) => {
      await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
      await leadReports($, h, 'coding-lead', 'cl-1', 'BLOCKED: S3', { slice: 'S3' })
      await report($, 'tl-1', 'test-lead', 'completed', 'TEST-STATUS: READY')
    },
    label: BLOCKED_SLICE,
  },
  {
    row: 'main dispatched coding-lead and it reported failed with empty text',
    setup: ($, h) => leadReports($, h, 'coding-lead', 'cl-1', '', { status: 'failed' }),
    label: BEFORE_DONE,
  },
  {
    row: 'coding-lead "cl-1" reported "BLOCKED: S3", then "cl-1" reported again "Summary\\nAll slices done", and main has not spawned since',
    setup: async ($, h) => {
      await codingLeadBlocked()($, h)
      await report($, 'cl-1', 'coding-lead', 'completed', 'Summary\nAll slices done')
    },
    label: BEFORE_DONE,
  },
  {
    row: 'main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then main spawned architect, which reported, then test-lead reported "TEST-STATUS: READY"',
    setup: async ($, h) => {
      await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
      await leadReports($, h, 'coding-lead', 'cl-1', 'BLOCKED: S3', { slice: 'S3' })
      await architectReported()($, h)
      await report($, 'tl-1', 'test-lead', 'completed', 'TEST-STATUS: READY')
    },
    label: BEFORE_DONE,
  },
  {
    row: 'main spawned test-lead "tl-1" and coding-lead "cl-1", test-lead reported "TEST-STATUS: BLOCKED\\nBLOCKED: T2", then coding-lead reported "BLOCKED: S3", then test-lead reported again "TEST-STATUS: READY"',
    setup: async ($, h) => {
      await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      await report($, 'tl-1', 'test-lead', 'completed', 'TEST-STATUS: BLOCKED\nBLOCKED: T2')
      await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S3')
      await report($, 'tl-1', 'test-lead', 'completed', 'TEST-STATUS: READY')
    },
    label: BLOCKED_SLICE,
  },
]

B95_ROWS.forEach(({ row, setup, label }, at) => {
  test(`B-95 row ${at + 1}: ${row} -> ${label}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)
    await setup($, h)

    await advisorStep($, h)

    await expectMarkers($, [`advisor · ${label}`])
  })
})

// ---- B-101 ----
// Scenario Outline: No advisor entry means no marker
// Each row is a negative; the positive control in the same test is a step that
// does name "advisor": its marker shows once, with no earlier call counted.
const B101_ROWS: { row: string; uses: any }[] = [
  { row: 'no serverToolUses field', uses: undefined },
  { row: 'an empty serverToolUses list', uses: [] },
  { row: 'one entry named "web_search"', uses: [{ id: 's-1', name: 'web_search', input: { query: 'x' }, startedAt: 1, endedAt: 2 }] },
  { row: 'one entry named "Advisor"', uses: [{ id: 's-1', name: 'Advisor', input: {}, startedAt: 1, endedAt: 2 }] },
]

B101_ROWS.forEach(({ row, uses }, at) => {
  test(`B-101 row ${at + 1}: ${row} -> no marker anywhere`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)

    const result = await step($, h, uses)

    expect(result).toEqual({
      turnId: MAIN_TURN,
      index: 0,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null,
      ...(uses === undefined ? {} : { serverToolUses: uses }),
    })
    await eachSurface($, (tree, surface) => {
      expect(show(surface, 'text naming the advisor', textOf(tree).match(/advisor/gi) ?? [])).toBe(show(surface, 'text naming the advisor', []))
    }, WIDE)

    // Positive control: an exact "advisor" entry draws one marker, and the
    // earlier step left no count behind.
    await advisorStep($, h)
    await expectMarkers($, [`advisor · ${UNCLASSIFIED}`])
  })
})

// ---- B-103 ----
// Scenario Outline: A main loop that is not boss gets no inferred reason
const B103_ROWS: { row: string; type: string | undefined }[] = [
  { row: '"reviewer"', type: 'reviewer' },
  { row: 'unset', type: undefined },
]

B103_ROWS.forEach(({ row, type }, at) => {
  test(`B-103 row ${at + 1}: the session's agent type is ${row}, coding-lead reported "BLOCKED: S3" -> ${UNCLASSIFIED}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = type
    await start($)
    await codingLeadBlocked()($, h)

    await advisorStep($, h)

    await expectMarkers($, [`advisor · ${UNCLASSIFIED}`])
  })
})

// ---- B-111 ----
// Scenario Outline: A submission that is not a person prompt starts no request
// Given main dispatched architect and it reported, a person prompt would clear
// the dispatched set (all work is finished); none of these does.
const B111_ROWS: { row: string; submit: any; drop?: true }[] = [
  { row: 'a prompt with origin "task-notification"', submit: { text: 'a task finished', origin: { kind: 'task-notification' } } },
  { row: 'a prompt with origin "peer"', submit: { text: 'hello from a peer', origin: { kind: 'peer' } } },
  { row: 'a prompt with origin "peer-send-message"', submit: { text: 'sent message', origin: { kind: 'peer-send-message' } } },
  { row: 'a prompt with origin "scheduled-trigger"', submit: { text: 'tick', origin: { kind: 'scheduled-trigger' } } },
  {
    row: 'the slash command "/agentflow-kenobi"',
    submit: { text: '/agentflow-kenobi', command: { name: 'agentflow-kenobi', args: '' }, origin: { kind: 'composer' } },
  },
  { row: 'a prompt marked isMeta', submit: { text: 'meta note', isMeta: true, origin: { kind: 'composer' } } },
  {
    row: 'a person prompt typed into a running turn (turnId set)',
    submit: { text: 'one more thing', turnId: MAIN_TURN, origin: { kind: 'composer' } },
  },
  { row: 'a person prompt that a hook beneath drops', submit: { text: 'dropped prompt', origin: { kind: 'composer' } }, drop: true },
]

B111_ROWS.forEach(({ row, submit, drop }, at) => {
  test(`B-111 row ${at + 1}: ${row} is submitted -> ${BEFORE_DONE}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    if (drop) h.promptAnswer = () => ({ drop: 'refused beneath' })
    await start($)
    await architectReported()($, h)

    await $.prompt.submit({ wait: false, ...submit })
    await advisorStep($, h)

    await expectMarkers($, [`advisor · ${BEFORE_DONE}`])
  })
})

// ---- B-112 ----
// Scenario Outline: A conversation swap resets the main loop's advisor state
// Rows 1 to 3: the swap is announced by classic.SessionStart with source "clear",
// "resume" or "fork".
type Swap = ($: any, h: any) => Promise<unknown>
const sessionStart = (source: string): Swap => $ => $.classic.SessionStart({ source })

const B112_ROWS: { n: number; row: string; swap: Swap }[] = [
  { n: 1, row: 'a classic.SessionStart arrives with source "clear"', swap: sessionStart('clear') },
  { n: 2, row: 'a classic.SessionStart arrives with source "resume"', swap: sessionStart('resume') },
  { n: 3, row: 'a classic.SessionStart arrives with source "fork"', swap: sessionStart('fork') },
]

B112_ROWS.forEach(({ n, row, swap }) => {
  test(`B-112 row ${n}: ${row} -> main reads "advisor · ${UNCLASSIFIED}", architect node keeps its marker`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)
    await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
    await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
    await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S3')
    await advisorStep($, h)
    await advisorStep($, h, 'arch-1')

    await swap($, h)
    await advisorStep($, h)

    await eachSurface($, (tree, surface) => {
      const role = textOf(findKey(tree, 'role-main|architect'))
      expect(show(surface, 'architect role node markers', role.match(MARKER) ?? [])).toBe(
        show(surface, 'architect role node markers', [`advisor · ${UNCLASSIFIED}`]),
      )

      // The pane without the architect's own role node and card.
      let rest = textOf(tree)
      for (const part of [textOf(findKey(tree, 'branch-arch-1')), role]) {
        if (part !== '') rest = rest.replace(part, '')
      }
      expect(show(surface, 'main markers', rest.match(MARKER) ?? [])).toBe(show(surface, 'main markers', [`advisor · ${UNCLASSIFIED}`]))
    }, WIDE)
  })
})

// ---- B-118 ----
// Scenario Outline: The viewer never alters a prompt, a refused swap, or a session start
// The mod holds advisor state first (an architect reported and main called the
// advisor), so a pass-through that is conditional on that state would show.
// hooks/register.tsx registers prompt.submit, session.load and turn.step hooks
// that call next(e) once and return its result unchanged, and classic.SessionStart
// is hooked the same way; these rows assert that pass-through.
type Passing = { n: number; row: string; call: ($: any, h: any) => Promise<unknown>; beneath: any }

const personPrompt = { text: 'hello boss', context: ['from beneath'], origin: { kind: 'composer' } }
const B118_ROWS: Passing[] = [
  {
    n: 1,
    row: 'a person prompt',
    beneath: personPrompt,
    call: async ($, h) => {
      h.promptAnswer = () => personPrompt
      return $.prompt.submit({ text: 'hello boss', wait: false, origin: { kind: 'composer' } })
    },
  },
  {
    n: 2,
    row: 'a prompt that a hook beneath drops',
    beneath: { drop: 'refused beneath' },
    call: async ($, h) => {
      h.promptAnswer = () => ({ drop: 'refused beneath' })
      return $.prompt.submit({ text: 'hello boss', wait: false, origin: { kind: 'composer' } })
    },
  },
  {
    n: 3,
    row: 'a session.load that a hook beneath answers with skip',
    beneath: { skip: 'refused beneath' },
    call: async ($, h) => {
      h.loadAnswer = () => ({ skip: 'refused beneath' })
      return $.session.load({ messages: [] })
    },
  },
  {
    n: 4,
    row: 'a classic.SessionStart with source "clear"',
    beneath: { additionalContext: ['from beneath'] },
    call: async ($, h) => {
      h.classicAnswer = { additionalContext: ['from beneath'] }
      return $.classic.SessionStart({ source: 'clear' })
    },
  },
]

B118_ROWS.forEach(({ n, row, call, beneath }) => {
  test(`B-118 row ${n}: ${row} passes through -> the caller receives the result from beneath`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)
    await architectReported()($, h)
    await advisorStep($, h)

    const result = await call($, h)

    expect(result).toEqual(beneath)
  })
})

// ---- B-105 ----
// Scenario Outline: The mod reads and repairs its advisor key at session start
// Each row: the session starts and, during session start, the mod writes the
// "advisor" key with the empty state; then a main-loop step includes "advisor",
// nothing fails, and the pane shows exactly one advisor marker (on main: main is
// boss and nothing else was dispatched, so it reads "unclassified").
// Beneath the mod, `state.set` of that key is recorded and passed on. Rows 2 and
// 3 also stub `state.get` of it: it calls next(e), keeps the version from
// beneath and replaces only the value, until the first state.set of that key
// lands. A state.get hook returns `{ value: { value, version } }` (the StateRead
// sits under `value`), so the replacement goes one level down.
const ADVISOR_KEY = { plugin: 'flow-viewer', key: 'advisor' } as const
const EMPTY_ADVISOR = { markers: [], requestSeq: 0, mainSpawnSeq: 0, mainDispatched: [] }

// Records every value written under the "advisor" key; `answer`, when given, is
// what reads of the key answer (at the version from beneath) until the mod first
// writes it. Returns the recorded writes, in order.
function advisorKey(on: any, answer?: { value: unknown }): any[] {
  const writes: any[] = []
  let written = false
  if (answer !== undefined) {
    on('state.get', ADVISOR_KEY, async (_: any, e: any, next: any) => {
      const read = await next(e)

      return written ? read : { ...read, value: { ...read.value, value: answer.value } }
    })
  }
  on('state.set', ADVISOR_KEY, async (_: any, e: any, next: any) => {
    writes.push(e.value)
    const result = await next(e)
    written = true

    return result
  })

  return writes
}

const B105_ROWS: { row: string; answer?: { value: unknown } }[] = [
  { row: 'the "advisor" key was never written' },
  {
    row: 'reads of the "advisor" key answer { markers: "x", mainSpawnSeq: "y" } at the version from beneath, until the mod first writes it',
    answer: { value: { markers: 'x', mainSpawnSeq: 'y' } },
  },
  { row: 'reads of the "advisor" key answer 42 at the version from beneath, until the mod first writes it', answer: { value: 42 } },
]

B105_ROWS.forEach(({ row, answer }, at) => {
  test(`B-105 row ${at + 1}: ${row} -> session start writes the empty "advisor" state, nothing fails, one marker "advisor · ${UNCLASSIFIED}" on main`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    const writes = advisorKey(on, answer)
    const failures: string[] = []
    const attempt = async (what: string, run: () => Promise<unknown>) => {
      try {
        await run()
      } catch (err) {
        failures.push(`${what}: ${String(err)}`)
      }
    }

    await attempt('session start', () => start($))
    const atStart = writes.slice()
    await attempt('main-loop step', () => advisorStep($, h))

    expect(failures).toEqual([])
    expect(`"advisor" writes during session start: ${atStart.length === 0 ? 'none' : 'some'}`).toBe('"advisor" writes during session start: some')
    expect(show('session start', 'first "advisor" value written', atStart[0])).toBe(show('session start', 'first "advisor" value written', EMPTY_ADVISOR))
    await expectMarkers($, [`advisor · ${UNCLASSIFIED}`])
  })
})

// ---- B-120 ----
// Scenario Outline: The registered session.load hook resets the advisor state on every bound swap
// A kit test of the real wiring: `register()` is called with a recording `on`,
// the hook it registered for "session.load" runs against a fake `$` whose state
// noun holds the advisor value (the kit's `update` works against a plain-object
// `$` that has `state.get` and `state.set` with `ifVersion`), and the stored
// value is read afterwards.
type StoredState = Map<string, { value: unknown; version: number }>

const ADVISOR_STORED = 'flow-viewer/advisor'

// A fake `$` over `stored`: get answers `{ value, version }` (a never-written key
// reads undefined at version 0), set honors `ifVersion` and bumps the version.
function fakeDollar(stored: StoredState) {
  const at = (ref: any) => `${ref.plugin}/${ref.key}`
  const copy = (value: unknown) => (value === undefined ? undefined : structuredClone(value))

  return {
    state: {
      async get(ref: any) {
        const held = stored.get(at(ref))

        return { value: copy(held?.value), version: held?.version ?? 0 }
      },
      async set(ref: any, value: unknown, options?: { ifVersion?: number }) {
        const version = stored.get(at(ref))?.version ?? 0
        if (options?.ifVersion !== undefined && options.ifVersion !== version) return { isSet: false, version }
        stored.set(at(ref), { value: copy(value), version: version + 1 })

        return { isSet: true, version: version + 1 }
      },
    },
    ui: { invalidate() {} },
  }
}

// The hooks `register()` registers, per event, in order; `on` returns something
// chainable.
function registeredHooks(): Map<string, any[]> {
  const hooks = new Map<string, any[]>()
  const on: any = (event: string, ...args: any[]) => {
    hooks.set(event, [...(hooks.get(event) ?? []), args[args.length - 1]])
    const chain: any = { catch: () => chain }

    return chain
  }
  register(on, {} as any)

  return hooks
}

const MAIN_MARKER = { id: 'm-main', loop: 'main', turnId: 't1', stepIndex: 0, requestSeq: 3, reason: UNCLASSIFIED }
const ARCH_MARKER = { id: 'm-arch', loop: 'arch-1', turnId: 't1', stepIndex: 1, requestSeq: 4, reason: UNCLASSIFIED }
const SEEDED_ADVISOR = {
  markers: [MAIN_MARKER, ARCH_MARKER],
  requestSeq: 5,
  mainSpawnSeq: 2,
  mainDispatched: ['coding-lead'],
  lastLeadReport: { agentId: 'cl-1', subagentType: 'coding-lead', blocked: true, mainSpawnSeq: 0 },
}
const KEPT_ROW = { role: 'user', handle: 'h-1' }

const AFTER_SWAP = {
  lastLeadReport: null,
  mainDispatched: [] as string[],
  markers: [ARCH_MARKER],
  requestSeq: 6,
  mainSpawnSeq: 2,
}

const B120_ROWS: { row: string; event: any; result: any; unchanged?: true }[] = [
  { row: '/clear, event { messages: [] }, next resolves { id: "s2" }', event: { messages: [] }, result: { id: 's2' } },
  { row: '/resume, event { id: "s-old" }, next resolves { id: "s-old" }', event: { id: 's-old' }, result: { id: 's-old' } },
  { row: '/branch, event { messages: [one kept row] }, next resolves { id: "s3" }', event: { messages: [KEPT_ROW] }, result: { id: 's3' } },
  {
    row: 'declared rewind (id and messages), event { id: "s1", messages: [one kept row] }, next resolves { id: "s1" }',
    event: { id: 's1', messages: [KEPT_ROW] },
    result: { id: 's1' },
  },
  { row: 'vetoed, event { messages: [] }, next resolves { skip: "on hold" }', event: { messages: [] }, result: { skip: 'on hold' }, unchanged: true },
]

B120_ROWS.forEach(({ row, event, result, unchanged }, at) => {
  const after = unchanged
    ? 'the advisor state is unchanged'
    : 'no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1'

  test(`B-120 row ${at + 1}: ${row} -> the hook returns the object next resolved; ${after}`, async () => {
    const hooks = registeredHooks().get('session.load') ?? []
    expect(`session.load hooks registered by register(): ${hooks.length > 0 ? 'some' : 'none'}`).toBe('session.load hooks registered by register(): some')

    const stored: StoredState = new Map([[ADVISOR_STORED, { value: structuredClone(SEEDED_ADVISOR), version: 1 }]])
    const returned = await hooks[0](fakeDollar(stored), event, Object.assign(async () => result, {}))

    expect(returned).toBe(result)
    const state: any = stored.get(ADVISOR_STORED)?.value
    if (unchanged) {
      expect(state).toEqual(SEEDED_ADVISOR)
      expect(state?.requestSeq).toBe(5)
      return
    }
    expect({
      lastLeadReport: state?.lastLeadReport ?? null,
      mainDispatched: state?.mainDispatched,
      markers: state?.markers,
      requestSeq: state?.requestSeq,
      mainSpawnSeq: state?.mainSpawnSeq,
    }).toEqual(AFTER_SWAP)
  })
})

// ---- B-107 ----
// Scenario Outline: The advisor marker color differs from every role color the pane draws
// The agent file an agent type reads its name and color from.
const agentFile = (name: string, color: string) => `---\nname: ${name}\ncolor: ${color}\n---\nYou are ${name}.\n`
const colorKey = (color: string) => `${color}_FOR_SUBAGENTS_ONLY`

// Every color a drawn node carries, as a Text color or a Box border color.
const colorsOf = (node: any): string[] =>
  everyNode(node).flatMap(n => [n.props?.color, n.props?.borderColor]).filter((c): c is string => typeof c === 'string')

const B107_ROWS: { row: string; colors: string[]; marker: string }[] = [
  {
    row: 'subtle (Boss, no color line), blue, green, cyan, pink, orange, yellow',
    colors: ['blue', 'green', 'cyan', 'pink', 'orange', 'yellow'],
    marker: colorKey('purple'),
  },
  { row: 'subtle only', colors: [], marker: colorKey('purple') },
  { row: 'subtle, purple (a project agent colored purple), blue', colors: ['purple', 'blue'], marker: colorKey('pink') },
  {
    row: 'all eight palette keys and subtle',
    colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'],
    marker: 'warning',
  },
]

B107_ROWS.forEach(({ row, colors, marker }, at) => {
  test(`B-107 row ${at + 1}: the drawn role colors are ${row} -> ${marker}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    for (const color of colors) h.files[`${AGENT_FILE_AT}/${color}-agent.md`] = agentFile(`${color}-agent`, color)
    await start($)
    for (const color of colors) await spawn($, h, `${color}-1`, { subagentType: `${color}-agent`, description: 'work' })

    await advisorStep($, h)

    await eachSurface($, (tree, surface) => {
      // The role colors the pane draws: the Boss card and each agent's card.
      const roles = colorsOf(findKey(tree, 'root-agent'))
      for (const color of colors) roles.push(...colorsOf(findKey(tree, `card-${color}-1`)))
      const expectedRoles = ['subtle', ...colors.map(colorKey)].sort()
      expect(show(surface, 'drawn role colors', [...new Set(roles)].sort())).toBe(show(surface, 'drawn role colors', expectedRoles))

      // The deepest element that draws the marker, and the color it carries.
      const drawn = everyNode(tree).filter(n => textOf(n).includes('advisor ·'))
      const node = drawn[drawn.length - 1]
      const own = node === undefined ? [] : colorsOf({ ...node, children: [] })
      expect(show(surface, 'advisor marker color', own[0] ?? '<no marker drawn>')).toBe(show(surface, 'advisor marker color', marker))
      expect(show(surface, 'marker among role colors', roles.includes(marker))).toBe(show(surface, 'marker among role colors', false))
    }, WIDE)
  })
})

// ---- B-253 ----
// Scenario Outline: An idle or waiting main dispatch is open work for the before-done checkpoint
// Each row: given the setup, the main loop's turn ends with the listing below,
// then a main-loop step lists an `advisor` server tool use; the main marker is
// read from the pane.
const listed = (id: string, over: any = {}) => ({
  id,
  description: 'a child',
  type: 'general-purpose',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'a child',
  startTime: 0,
  cwd: '/',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: true,
  ...over,
})

const mainTurnEnd = ($: any) =>
  $.turn.complete({ answer: 'a', durationMs: 5, isAborted: false, turnId: MAIN_TURN, reason: 'answer' })

// architect reported "STATUS: DESIGN", then general-purpose "bg-1" was spawned.
const backgroundOpen: Scene = async ($, h) => {
  await architectReported()($, h)
  await spawn($, h, 'bg-1', { subagentType: 'general-purpose', description: 'background work' })
}

const B253_ROWS: { row: string; setup: Scene; agents: any[]; label: string }[] = [
  {
    row: 'architect reported "STATUS: DESIGN", general-purpose "bg-1" spawned, the listing names bg-1 idle',
    setup: backgroundOpen,
    agents: [listed('bg-1', { status: 'idle' })],
    label: UNCLASSIFIED,
  },
  {
    row: 'architect reported "STATUS: DESIGN", general-purpose "bg-1" spawned, the listing names bg-1 waiting',
    setup: backgroundOpen,
    agents: [listed('bg-1', { status: 'waiting' })],
    label: UNCLASSIFIED,
  },
  {
    row: 'architect reported "STATUS: DESIGN", general-purpose "bg-1" spawned, the listing names bg-1 completed',
    setup: backgroundOpen,
    agents: [listed('bg-1', { status: 'completed', taskStatus: 'completed' })],
    label: BEFORE_DONE,
  },
  {
    row: 'coding-lead "cl-1" with coder "c-1" on "S1: work" completed, cl-1 has not reported and the listing names cl-1 idle',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
      await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: work' })
      await report($, 'c-1', 'coder', 'completed', 'done', { parentAgentId: 'cl-1' })
    },
    agents: [
      listed('cl-1', { type: 'coding-lead', status: 'idle' }),
      listed('c-1', { type: 'coder', status: 'completed', taskStatus: 'completed', parentId: 'cl-1' }),
    ],
    label: UNCLASSIFIED,
  },
]

B253_ROWS.forEach(({ row, setup, agents, label }, at) => {
  test(`B-253 row ${at + 1}: ${row} -> ${label}`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)
    await setup($, h)
    h.agents = agents
    await mainTurnEnd($)

    await advisorStep($, h)

    await expectMarkers($, [`advisor · ${label}`])
  })
})
