// Startup forwarding tests for the flow-viewer mod, as Scenario Outline rows:
// B-241 (session.start forwards to next exactly once when the mod's own work
// fails), B-242 (classic.SessionStart forwards to next exactly once when the
// mod's own work fails), B-260 (turn.complete forwards to next exactly once
// when the mod's own work fails) and B-261 (agent.report forwards to next
// exactly once when the mod's own work fails).
//
// The pattern is the B-120 one of advisor-params.test.tsx: `register()` is called
// with a recording `on`, the hook it registered for the event is called directly
// with a fake `$` and a spy `next`, and what the hook did and returned is read
// afterwards. The fake `$` carries the nouns the two hooks and the helpers they
// call reach for: state.get and state.set (with `ifVersion`), session.id,
// session.info, session.cwd, session.usage, agent.list, clock.now, clock.after,
// clock.every, ui.status, ui.invalidate, ui.resolve, command.register, vcs.list,
// vcs.detect and env.get. Each row sets the switches that make one of them fail.
//
// Row labels: every Examples row is its own test, named `B-nnn row <n>: <row>`,
// so a failing row names itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { COMMAND, SESSION_ID, SHORT_ID } from './harness'
import { register } from '../hooks/register'

const STATUS_TEXT = `agent (no agent) · session id ${SHORT_ID}`

type StoredState = Map<string, { value: unknown; version: number }>

type Failures = {
  // Every state.set rejects.
  setAll?: boolean
  // state.set of these keys rejects.
  setKeys?: string[]
  // ui.status: throws synchronously, or returns a rejected promise.
  status?: 'throw' | 'reject'
  // command.register rejects ("the name is taken").
  register?: boolean
  // ui.invalidate throws synchronously.
  invalidate?: boolean
  // clock.every throws synchronously.
  every?: boolean
  // vcs.list and vcs.detect answer that the asked path is a git working copy on
  // branch "main", so a session cwd change shows a branch and changes the snapshot.
  repo?: boolean
}

const REGISTER_ERROR = 'the name "agentflow-kenobi" is taken'

const topLevelAgent = (id: string) => ({
  id,
  description: 'a top-level agent',
  type: 'general-purpose',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'a top-level agent',
  startTime: 0,
  cwd: '/',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: true,
})

// A fake `$` over `stored`, with the switches `failures` sets; `seen` records what
// the mod called: the calls in order, the keys written, the status texts and the
// registered commands.
function fakeDollar(failures: Failures = {}, listing: unknown[] = []) {
  const stored: StoredState = new Map()
  const seen = {
    calls: [] as string[],
    writes: [] as string[],
    statuses: [] as string[],
    registers: [] as any[],
  }
  const at = (ref: any) => `${ref.plugin}/${ref.key}`
  const copy = (value: unknown) => (value === undefined ? undefined : structuredClone(value))

  const $: any = {
    state: {
      async get(ref: any) {
        const held = stored.get(at(ref))

        return { value: copy(held?.value), version: held?.version ?? 0 }
      },
      async set(ref: any, value: unknown, options?: { ifVersion?: number }) {
        seen.writes.push(ref.key)
        if (failures.setAll || failures.setKeys?.includes(ref.key)) throw new Error(`state.set of "${ref.key}" failed`)
        const version = stored.get(at(ref))?.version ?? 0
        if (options?.ifVersion !== undefined && options.ifVersion !== version) return { isSet: false, version }
        stored.set(at(ref), { value: copy(value), version: version + 1 })

        return { isSet: true, version: version + 1 }
      },
    },
    session: {
      id: async () => SESSION_ID,
      info: async () => ({ transcriptPath: '' }),
      cwd: async () => '/',
      root: async () => '/',
      usage: async () => ({ rateLimits: [] }),
    },
    agent: { list: async () => listing.slice() },
    clock: {
      now: async () => 1000,
      after: () => ({ cancel() {} }),
      every: () => {
        if (failures.every) throw new Error('clock.every threw')

        return { cancel() {} }
      },
    },
    ui: {
      status(text: string) {
        seen.calls.push(`ui.status:${text}`)
        seen.statuses.push(text)
        if (failures.status === 'throw') throw new Error('the status line threw')
        if (failures.status === 'reject') return Promise.reject(new Error('the status line was refused'))

        return undefined
      },
      invalidate() {
        if (failures.invalidate) throw new Error('ui.invalidate threw')
      },
      resolve: async () => undefined,
    },
    command: {
      async register(input: any) {
        seen.calls.push('command.register')
        seen.registers.push({ ...input })
        if (failures.register) throw new Error(REGISTER_ERROR)

        return { command: input.name }
      },
    },
    vcs: {
      list: async (input: any) => (failures.repo ? [{ vcs: 'git', path: input.path }] : []),
      detect: async (input: any) => (failures.repo ? { vcs: 'git', root: input.path, branch: 'main' } : undefined),
    },
    env: { get: async () => undefined },
  }

  return { $, seen, stored }
}

// The hook `register()` registered for `event`.
function registeredHook(event: string): any {
  const hooks = new Map<string, any[]>()
  const on: any = (name: string, ...args: any[]) => {
    hooks.set(name, [...(hooks.get(name) ?? []), args[args.length - 1]])
    const chain: any = { catch: () => chain }

    return chain
  }
  register(on, {} as any)
  const found = hooks.get(event) ?? []
  expect(`${event} hooks registered by register(): ${found.length > 0 ? 'some' : 'none'}`).toBe(`${event} hooks registered by register(): some`)

  return found[0]
}

// The spy `next`: records its arguments and resolves `answer`, or rejects `error`.
function spyNext(outcome: { answer?: unknown; error?: unknown } = {}) {
  const answer = outcome.answer ?? { cwd: '/' }
  const received: unknown[][] = []
  const next = async (...args: unknown[]) => {
    received.push(args)
    if (outcome.error !== undefined) throw outcome.error

    return answer
  }

  return { next, received, answer }
}

// Runs `hook` and reports whether it resolved (with the value) or rejected (with
// the reason), so a rejected hook is one failed assertion, not a thrown test.
async function settle(run: () => Promise<unknown>): Promise<{ resolved: true; value: unknown } | { resolved: false; reason: unknown }> {
  try {
    return { resolved: true, value: await run() }
  } catch (reason) {
    return { resolved: false, reason }
  }
}

const describeOutcome = (outcome: Awaited<ReturnType<typeof settle>>) =>
  outcome.resolved ? 'resolved' : `rejected (${String((outcome.reason as any)?.message ?? outcome.reason)})`

const START_EVENT = { cwd: '/', surface: 'desktop', isInteractive: true }

// ---- B-241 ----
// Scenario Outline: session.start forwards to next exactly once when the mod's own work fails
const RUNNING_GENERAL = [topLevelAgent('gp-1')]

const B241_ROWS: {
  row: string
  failures: Failures
  listing?: unknown[]
  extra?: (seen: ReturnType<typeof fakeDollar>['seen']) => void
}[] = [
  {
    row: '`command.register` rejects "the name is taken"',
    failures: { register: true },
    extra: seen => {
      const status = seen.calls.indexOf(`ui.status:${STATUS_TEXT}`)
      const register = seen.calls.indexOf('command.register')
      expect(status).toBeGreaterThanOrEqual(0)
      expect(register).toBeGreaterThan(status)
    },
  },
  {
    row: '`ui.status` throws synchronously',
    failures: { status: 'throw' },
    extra: seen => {
      expect(seen.registers).toHaveLength(1)
      expect(seen.registers[0].name).toBe(COMMAND)
    },
  },
  {
    row: '`ui.status` returns a rejected promise',
    failures: { status: 'reject' },
    extra: seen => {
      expect(seen.registers).toHaveLength(1)
    },
  },
  {
    row: 'every `state.set` rejects, the listing is []',
    failures: { setAll: true },
    listing: [],
    extra: seen => {
      expect(seen.statuses).toHaveLength(1)
      expect(seen.registers).toHaveLength(1)
    },
  },
  {
    row: 'every `state.set` rejects, the listing names one running top-level general-purpose agent',
    failures: { setAll: true },
    listing: RUNNING_GENERAL,
    extra: seen => {
      expect(seen.statuses).toHaveLength(1)
      expect(seen.registers).toHaveLength(1)
    },
  },
  {
    row: '`ui.status` throws and `command.register` rejects',
    failures: { status: 'throw', register: true },
  },
]

B241_ROWS.forEach(({ row, failures, listing, extra }, at) => {
  test(`B-241 row ${at + 1}: ${row} -> session.start resolves, next is called once with the same event, the hook returns what next resolved`, async () => {
    const hook = registeredHook('session.start')
    const { $, seen } = fakeDollar(failures, listing)
    const spy = spyNext()

    const outcome = await settle(() => hook($, START_EVENT, spy.next))

    expect(`session.start hook: ${describeOutcome(outcome)}`).toBe('session.start hook: resolved')
    expect(spy.received).toHaveLength(1)
    expect(spy.received[0]).toHaveLength(1)
    expect(spy.received[0]![0]).toBe(START_EVENT)
    expect(outcome.resolved && outcome.value).toBe(spy.answer)
    extra?.(seen)
  })
})

test('B-241 row 7: nothing fails, but next rejects with error X -> session.start rejects with the same X', async () => {
  const hook = registeredHook('session.start')
  const { $ } = fakeDollar()
  const failure = new Error('X: the engine beneath failed')
  const spy = spyNext({ error: failure })

  const outcome = await settle(() => hook($, START_EVENT, spy.next))

  expect(spy.received).toHaveLength(1)
  expect(spy.received[0]![0]).toBe(START_EVENT)
  expect(outcome.resolved).toBe(false)
  expect(!outcome.resolved && outcome.reason).toBe(failure)
})

// ---- B-242 ----
// Scenario Outline: classic.SessionStart forwards to next exactly once when the mod's own work fails
const B242_ROWS: {
  row: string
  event: Record<string, unknown>
  failures: Failures
  extra?: (seen: ReturnType<typeof fakeDollar>['seen']) => void
}[] = [
  {
    row: '{ source: "startup" }, `ui.status` throws',
    event: { source: 'startup' },
    failures: { status: 'throw' },
  },
  {
    row: '{ source: "clear" }, `state.set` of the "identity" key rejects',
    event: { source: 'clear' },
    failures: { setKeys: ['identity'] },
    extra: seen => {
      expect(seen.writes).toContain('advisor')
    },
  },
  {
    row: '{ source: "clear" }, `ui.status` throws',
    event: { source: 'clear' },
    failures: { status: 'throw' },
    extra: seen => {
      expect(seen.writes).toContain('advisor')
    },
  },
  {
    row: '{ source: "startup", agent_id: "a-1" }, nothing fails (regression)',
    event: { source: 'startup', agent_id: 'a-1' },
    failures: {},
    extra: seen => {
      expect(seen.statuses).toHaveLength(0)
      expect(seen.writes).toHaveLength(0)
    },
  },
]

B242_ROWS.forEach(({ row, event, failures, extra }, at) => {
  test(`B-242 row ${at + 1}: ${row} -> classic.SessionStart resolves, next is called once with the same event, the hook returns what next resolved`, async () => {
    const hook = registeredHook('classic.SessionStart')
    const { $, seen } = fakeDollar(failures)
    const spy = spyNext()

    const outcome = await settle(() => hook($, event, spy.next))

    expect(`classic.SessionStart hook: ${describeOutcome(outcome)}`).toBe('classic.SessionStart hook: resolved')
    expect(spy.received).toHaveLength(1)
    expect(spy.received[0]).toHaveLength(1)
    expect(spy.received[0]![0]).toBe(event)
    expect(outcome.resolved && outcome.value).toBe(spy.answer)
    extra?.(seen)
  })
})

test('B-242 row 5: { source: "startup" }, next rejects with error X -> classic.SessionStart rejects with the same X', async () => {
  const hook = registeredHook('classic.SessionStart')
  const { $ } = fakeDollar()
  const event = { source: 'startup' }
  const failure = new Error('X: the engine beneath failed')
  const spy = spyNext({ error: failure })

  const outcome = await settle(() => hook($, event, spy.next))

  expect(spy.received).toHaveLength(1)
  expect(spy.received[0]![0]).toBe(event)
  expect(outcome.resolved).toBe(false)
  expect(!outcome.resolved && outcome.reason).toBe(failure)
})

// ---- B-260 ----
// Scenario Outline: turn.complete forwards to next exactly once when the mod's own work fails
const TURN_EVENT = { turnId: 'turn-1' }

const B260_ROWS: {
  row: string
  failures: Failures
  extra?: (seen: ReturnType<typeof fakeDollar>['seen']) => void
}[] = [
  {
    row: '`state.set` of the "bossWorking" key rejects',
    failures: { setKeys: ['bossWorking'] },
    extra: seen => {
      expect(seen.writes).toEqual(['bossWorking'])
    },
  },
  {
    row: '`state.set` of the "agentNodes" key rejects',
    failures: { setKeys: ['agentNodes'] },
    extra: seen => {
      expect(seen.writes).toEqual(['bossWorking', 'bossAgents', 'pipeline', 'agentNodes'])
    },
  },
  {
    row: 'every `state.set` rejects',
    failures: { setAll: true },
    extra: seen => {
      expect(seen.writes).toEqual(['bossWorking'])
    },
  },
  {
    row: '`ui.invalidate` throws after next resolves',
    failures: { invalidate: true },
  },
  {
    row: 'nothing fails (regression)',
    failures: {},
    extra: seen => {
      expect(seen.writes).toContain('bossWorking')
      expect(seen.writes).toContain('bossAgents')
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
      expect(seen.writes).toContain('droppedIds')
    },
  },
]

B260_ROWS.forEach(({ row, failures, extra }, at) => {
  test(`B-260 row ${at + 1}: ${row} -> turn.complete resolves, next is called once with the same event, the hook returns what next resolved`, async () => {
    const hook = registeredHook('turn.complete')
    const { $, seen } = fakeDollar(failures)
    const spy = spyNext()

    const outcome = await settle(() => hook($, TURN_EVENT, spy.next))

    expect(`turn.complete hook: ${describeOutcome(outcome)}`).toBe('turn.complete hook: resolved')
    expect(spy.received).toHaveLength(1)
    expect(spy.received[0]).toHaveLength(1)
    expect(spy.received[0]![0]).toBe(TURN_EVENT)
    expect(outcome.resolved && outcome.value).toBe(spy.answer)
    extra?.(seen)
  })
})

test('B-260 row 5: nothing fails, but next rejects with error X -> turn.complete rejects with the same X', async () => {
  const hook = registeredHook('turn.complete')
  const { $ } = fakeDollar()
  const failure = new Error('X: the engine beneath failed')
  const spy = spyNext({ error: failure })

  const outcome = await settle(() => hook($, TURN_EVENT, spy.next))

  expect(spy.received).toHaveLength(1)
  expect(spy.received[0]![0]).toBe(TURN_EVENT)
  expect(outcome.resolved).toBe(false)
  expect(!outcome.resolved && outcome.reason).toBe(failure)
})

// ---- B-261 ----
// Scenario Outline: agent.report forwards to next exactly once when the mod's own work fails
// The event carries no parentAgentId, so the hook also updates "bossAgents"
// before next: the first row fails there, the rows after it fail in the mod's
// work under next.
const REPORT_EVENT = { agentId: 'a-1', subagentType: 'coder', provider: 'test-provider', status: 'completed', text: 'done' }

const B261_ROWS: {
  row: string
  failures: Failures
  extra?: (seen: ReturnType<typeof fakeDollar>['seen']) => void
}[] = [
  {
    row: '`state.set` of the "bossAgents" key rejects (before next)',
    failures: { setKeys: ['bossAgents'] },
    extra: seen => {
      expect(seen.writes).toContain('bossAgents')
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: '`state.set` of the "pipeline" key rejects (under next)',
    failures: { setKeys: ['pipeline'] },
    extra: seen => {
      expect(seen.writes).toContain('bossAgents')
      expect(seen.writes).toContain('pipeline')
    },
  },
  {
    row: '`state.set` of the "agentNodes" key rejects (under next)',
    failures: { setKeys: ['agentNodes'] },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: 'every `state.set` rejects',
    failures: { setAll: true },
    extra: seen => {
      expect(seen.writes).toContain('bossAgents')
    },
  },
  {
    row: 'nothing fails (regression)',
    failures: {},
    extra: seen => {
      expect(seen.writes).toContain('bossAgents')
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
]

B261_ROWS.forEach(({ row, failures, extra }, at) => {
  test(`B-261 row ${at + 1}: ${row} -> agent.report resolves, next is called once with the same event, the hook returns what next resolved`, async () => {
    const hook = registeredHook('agent.report')
    const { $, seen } = fakeDollar(failures)
    const spy = spyNext()

    const outcome = await settle(() => hook($, REPORT_EVENT, spy.next))

    expect(`agent.report hook: ${describeOutcome(outcome)}`).toBe('agent.report hook: resolved')
    expect(spy.received).toHaveLength(1)
    expect(spy.received[0]).toHaveLength(1)
    expect(spy.received[0]![0]).toBe(REPORT_EVENT)
    expect(outcome.resolved && outcome.value).toBe(spy.answer)
    extra?.(seen)
  })
})

test('B-261 row 6: nothing fails, but next rejects with error X -> agent.report rejects with the same X', async () => {
  const hook = registeredHook('agent.report')
  const { $ } = fakeDollar()
  const failure = new Error('X: the engine beneath failed')
  const spy = spyNext({ error: failure })

  const outcome = await settle(() => hook($, REPORT_EVENT, spy.next))

  expect(spy.received).toHaveLength(1)
  expect(spy.received[0]![0]).toBe(REPORT_EVENT)
  expect(outcome.resolved).toBe(false)
  expect(!outcome.resolved && outcome.reason).toBe(failure)
})

// ---- B-274 .. B-280 ----
// Scenario Outlines: agent.spawn (B-274) and tool.call TaskCreate (B-275) keep
// the spawn or tool call that already happened when the mod's work after next
// fails; turn.start (B-276), classic.CwdChanged (B-277), session.measure
// (B-278), ui.message of usage-motion (B-279) and ui.fault of usage-motion
// (B-280) still forward to next when the mod's work before next fails. In every
// one, next's own rejection still propagates.
//
// All seven share one runner. A row names the switches that make the mod's work
// fail (`failures`), optionally an event of its own, the answer next resolves,
// and a `prime` step that runs on the same `register()` call before the failing
// switches in `after` are turned on (usage-motion and the cwd reset need state
// an earlier hook call built). The last row of each outline is "next rejects
// with error X".
type ForwardingContext = {
  hooks: Record<string, any>
  hook: any
  $: any
}

type ForwardingRow = {
  row: string
  failures: Failures
  after?: Failures
  event?: Record<string, unknown>
  answer?: unknown
  prime?: (context: ForwardingContext) => Promise<void>
  extra?: (seen: ReturnType<typeof fakeDollar>['seen']) => void
}

// One `register()` call; the first hook it registered for each of `events`.
function registeredHooks(events: string[]): Record<string, any> {
  const hooks = new Map<string, any[]>()
  const on: any = (name: string, ...args: any[]) => {
    hooks.set(name, [...(hooks.get(name) ?? []), args[args.length - 1]])
    const chain: any = { catch: () => chain }

    return chain
  }
  register(on, {} as any)

  return Object.fromEntries(
    events.map(event => {
      const found = hooks.get(event) ?? []
      expect(`${event} hooks registered by register(): ${found.length > 0 ? 'some' : 'none'}`).toBe(`${event} hooks registered by register(): some`)

      return [event, found[0]]
    }),
  )
}

function defineForwardingRows(
  id: string,
  hookName: string,
  defaultEvent: Record<string, unknown>,
  defaultAnswer: unknown,
  rows: ForwardingRow[],
) {
  rows.forEach(({ row, failures, after, event = defaultEvent, answer = defaultAnswer, prime, extra }, at) => {
    test(`${id} row ${at + 1}: ${row} -> ${hookName} resolves, next is called once with the same event, the hook returns what next resolved`, async () => {
      const hooks = registeredHooks([hookName, 'session.measure'])
      const hook = hooks[hookName]
      const live = { ...failures }
      const { $, seen } = fakeDollar(live)
      const spy = spyNext({ answer })
      await prime?.({ hooks, hook, $ })
      Object.assign(live, after)
      spy.received.length = 0

      const outcome = await settle(() => hook($, event, spy.next))

      expect(`${hookName} hook: ${describeOutcome(outcome)}`).toBe(`${hookName} hook: resolved`)
      expect(spy.received).toHaveLength(1)
      expect(spy.received[0]).toHaveLength(1)
      expect(spy.received[0]![0]).toBe(event)
      expect(outcome.resolved && outcome.value).toBe(spy.answer)
      extra?.(seen)
    })
  })

  test(`${id} row ${rows.length + 1}: nothing fails, but next rejects with error X -> ${hookName} rejects with the same X`, async () => {
    const hook = registeredHooks([hookName])[hookName]
    const { $ } = fakeDollar()
    const failure = new Error('X: the engine beneath failed')
    const spy = spyNext({ answer: defaultAnswer, error: failure })

    const outcome = await settle(() => hook($, defaultEvent, spy.next))

    expect(spy.received).toHaveLength(1)
    expect(spy.received[0]![0]).toBe(defaultEvent)
    expect(outcome.resolved).toBe(false)
    expect(!outcome.resolved && outcome.reason).toBe(failure)
  })
}

// ---- B-274 ----
// Scenario Outline: agent.spawn keeps the spawn that already happened when the mod's work fails
const SPAWN_EVENT = { subagentType: 'coder', description: 'a slice', prompt: 'do the slice' }

defineForwardingRows('B-274', 'agent.spawn', SPAWN_EVENT, { agentId: 'a-1' }, [
  {
    row: '`state.set` of the "pipeline" key rejects (after next)',
    failures: { setKeys: ['pipeline'] },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
    },
  },
  {
    row: '`state.set` of the "advisor" key rejects (after next)',
    failures: { setKeys: ['advisor'] },
    extra: seen => {
      expect(seen.writes).toContain('advisor')
      expect(seen.writes).toContain('pipeline')
    },
  },
  {
    row: '`state.set` of the "agentNodes" key rejects (after next)',
    failures: { setKeys: ['agentNodes'] },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: 'every `state.set` rejects',
    failures: { setAll: true },
    extra: seen => {
      expect(seen.writes).toContain('advisor')
    },
  },
  {
    row: '`ui.invalidate` throws after next resolves',
    failures: { invalidate: true },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: 'next resolves with no agentId, `ui.invalidate` throws',
    failures: { invalidate: true },
    answer: {},
    extra: seen => {
      expect(seen.writes).toHaveLength(0)
    },
  },
])

// ---- B-275 ----
// Scenario Outline: tool.call TaskCreate keeps the tool call that already happened when the mod's work fails
const TASK_SUBJECT = 'impl: /r | p1 | coding-lead "cl-1"'
const TASK_EVENT = { tool: 'TaskCreate' }
const TASK_ANSWER = { result: { task: { subject: TASK_SUBJECT } } }

defineForwardingRows('B-275', 'tool.call', TASK_EVENT, TASK_ANSWER, [
  {
    row: '`state.set` of the "pipeline" key rejects (subject from result.task)',
    failures: { setKeys: ['pipeline'] },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
    },
  },
  {
    row: '`state.set` of the "agentNodes" key rejects (subject from result.task)',
    failures: { setKeys: ['agentNodes'] },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: 'every `state.set` rejects (subject from e.subject, result has no task)',
    failures: { setAll: true },
    event: { tool: 'TaskCreate', subject: TASK_SUBJECT },
    answer: { result: {} },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
    },
  },
  {
    row: '`ui.invalidate` throws after next resolves',
    failures: { invalidate: true },
    extra: seen => {
      expect(seen.writes).toContain('pipeline')
      expect(seen.writes).toContain('agentNodes')
    },
  },
  {
    row: 'e.agentId is set, every `state.set` rejects (the mod does no work)',
    failures: { setAll: true },
    event: { tool: 'TaskCreate', agentId: 'a-1' },
    extra: seen => {
      expect(seen.writes).toHaveLength(0)
    },
  },
  {
    row: 'next resolves an error result, every `state.set` rejects (the mod does no work)',
    failures: { setAll: true },
    answer: { isError: true, result: { task: { subject: TASK_SUBJECT } } },
    extra: seen => {
      expect(seen.writes).toHaveLength(0)
    },
  },
])

// ---- B-276 ----
// Scenario Outline: turn.start forwards to next when the mod's work fails
const TURN_START_EVENT = { turnId: 'turn-1' }

defineForwardingRows('B-276', 'turn.start', TURN_START_EVENT, { cwd: '/' }, [
  {
    row: '`state.set` of the "bossWorking" key rejects (before next)',
    failures: { setKeys: ['bossWorking'] },
    extra: seen => {
      expect(seen.writes).toEqual(['bossWorking'])
    },
  },
  {
    row: 'every `state.set` rejects',
    failures: { setAll: true },
    extra: seen => {
      expect(seen.writes).toEqual(['bossWorking'])
    },
  },
  {
    row: 'e.agentId is set, every `state.set` rejects (the mod writes nothing)',
    failures: { setAll: true },
    event: { turnId: 'turn-1', agentId: 'a-1' },
    extra: seen => {
      expect(seen.writes).toHaveLength(0)
    },
  },
])

// ---- B-277 ----
// Scenario Outline: classic.CwdChanged forwards to next when the mod's work fails
const CWD_EVENT = { session_id: 's', transcript_path: '', cwd: '/repo/app/src', old_cwd: '/repo/app', new_cwd: '/repo/app/src' }

defineForwardingRows('B-277', 'classic.CwdChanged', CWD_EVENT, { cwd: '/repo/app/src' }, [
  {
    row: 'the new cwd is a git working copy on "main", `ui.invalidate` throws',
    failures: { repo: true, invalidate: true },
  },
  {
    row: 'a branch is already shown, the new cwd resets it, `ui.invalidate` throws',
    failures: { repo: true },
    after: { invalidate: true },
    event: { ...CWD_EVENT, cwd: '/tmp/plain', new_cwd: '/tmp/plain' },
    prime: async ({ hook, $ }) => {
      await hook($, CWD_EVENT, spyNext().next)
    },
  },
  {
    row: 'e.agent_id is set, `ui.invalidate` throws (the mod does no work)',
    failures: { repo: true, invalidate: true },
    event: { ...CWD_EVENT, agent_id: 'a-1' },
  },
])

// ---- B-278 ----
// Scenario Outline: session.measure forwards to next when the mod's work fails
const MEASURE_EVENT = { context: { window: 200000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 40 }], changed: ['rateLimits'] }

defineForwardingRows('B-278', 'session.measure', MEASURE_EVENT, { measured: true }, [
  {
    row: 'the first usage reading shows, `ui.invalidate` throws',
    failures: { invalidate: true },
  },
  {
    row: 'rateLimits is [], `ui.invalidate` throws (nothing changes, the mod does no work)',
    failures: { invalidate: true },
    event: { context: { window: 200000 }, rateLimits: [], changed: ['rateLimits'] },
  },
])

// ---- B-279 ----
// Scenario Outline: ui.message of usage-motion forwards to next when the mod's work fails
// The first ui.message hook register() registers is the usage-motion one. A ship
// in flight is the state an animating message needs, so two rising readings
// (40%, then 50%) run first on the same register() call.
const MESSAGE_EVENT = {
  surface: 'desktop',
  component: 'Pane',
  requestId: 'flow',
  element: 'usage-motion',
  module: './usage-motion.tsx',
  data: { mayAnimate: true },
}

const primeShipInFlight = async ({ hooks, $ }: ForwardingContext) => {
  for (const percentUsed of [40, 50]) {
    await hooks['session.measure']($, { ...MEASURE_EVENT, rateLimits: [{ kind: 'five_hour', percentUsed }] }, spyNext().next)
  }
}

defineForwardingRows('B-279', 'ui.message', MESSAGE_EVENT, { handled: true }, [
  {
    row: 'a ship is in flight, the surface may animate, `ui.invalidate` throws',
    failures: {},
    after: { invalidate: true },
    prime: primeShipInFlight,
  },
  {
    row: 'a ship is in flight, the surface may animate, `clock.every` throws',
    failures: {},
    after: { every: true },
    prime: primeShipInFlight,
  },
  {
    row: 'no ship is in flight, `ui.invalidate` throws (the mod does no work that calls it)',
    failures: { invalidate: true },
  },
])

// ---- B-280 ----
// Scenario Outline: ui.fault of usage-motion forwards to next when the mod's work fails
const FAULT_EVENT = {
  surface: 'desktop',
  component: 'Pane',
  requestId: 'flow',
  element: 'usage-motion',
  module: './usage-motion.tsx',
  phase: 'render',
  reason: 'the module failed without a message',
}

defineForwardingRows('B-280', 'ui.fault', FAULT_EVENT, { handled: true }, [
  {
    row: 'the fault is the flow pane\'s, `ui.invalidate` throws',
    failures: { invalidate: true },
  },
  {
    row: 'the fault is another pane\'s (requestId "other"), `ui.invalidate` throws (the mod does no work)',
    failures: { invalidate: true },
    event: { ...FAULT_EVENT, requestId: 'other' },
  },
])
