// Message sequence tests for the flow-viewer mod, as Scenario Outline rows:
// B-292 .. B-295 (nextMessageSeq: one globally monotonic counter for same-
// millisecond collisions and backward clock steps; normal timestamps keep plain
// `${id}:${dir}:${at}` ids and carry no seq).
//
// nextMessageSeq is a closure inside register() and is not exported, so it is
// observed through the registered `agent.report` hook (key `${agentId}:up`): the
// hook stamps `clock.now()` on the agent's message and stores the seq (when there
// is one) on that message in the "agentNodes" state. One register() call is used
// per test, so the closure state is shared across the reports a test sends.
//
// Row labels: every Examples row is its own test, named `B-nnn row <n>: <row>`.
import { expect, test } from 'claude-code/testing'
import { SESSION_ID } from './harness'
import { register } from '../hooks/register'

type StoredState = Map<string, { value: unknown; version: number }>

// A fake `$` over `stored`; `clock.now` answers whatever `clock.at` holds, so a
// test scripts the timestamp of each report by setting it before the call.
function fakeDollar() {
  const stored: StoredState = new Map()
  const clock = { at: 1000 }
  const at = (ref: any) => `${ref.plugin}/${ref.key}`
  const copy = (value: unknown) => (value === undefined ? undefined : structuredClone(value))

  const $: any = {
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
    session: {
      id: async () => SESSION_ID,
      info: async () => ({ transcriptPath: '' }),
      cwd: async () => '/',
      root: async () => '/',
      usage: async () => ({ rateLimits: [] }),
    },
    agent: { list: async () => [] },
    clock: {
      now: async () => clock.at,
      after: () => ({ cancel() {} }),
      every: () => ({ cancel() {} }),
    },
    ui: {
      status: () => undefined,
      invalidate() {},
      resolve: async () => undefined,
    },
    command: { register: async (input: any) => ({ command: input.name }) },
    vcs: { list: async () => [], detect: async () => undefined },
    env: { get: async () => undefined },
  }

  return { $, stored, clock }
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

// One session of reports against one register() call.
function reporter() {
  const hook = registeredHook('agent.report')
  const { $, stored, clock } = fakeDollar()
  const next = async () => ({})

  // Sends an agent.report for `agentId` stamped `at`, and answers the stamp the
  // mod left on that agent's message: its `at` and its `seq` (undefined if none).
  async function report(agentId: string, at: number): Promise<{ at: unknown; seq: unknown }> {
    clock.at = at
    await hook($, { agentId, subagentType: 'coder', provider: 'test-provider', status: 'completed', text: `done at ${at}` }, next)
    const held = stored.get('flow-viewer/agentNodes')?.value as { id: string; message?: { at?: number; seq?: number } }[] | undefined
    const node = held?.find(candidate => candidate.id === agentId)
    expect(`agent ${agentId} has a message after the report: ${node?.message === undefined ? 'no' : 'yes'}`).toBe(
      `agent ${agentId} has a message after the report: yes`,
    )

    return { at: node?.message?.at, seq: node?.message?.seq }
  }

  return { report }
}

// ---- B-292 ----
// Scenario: a backward clock step never reuses an earlier same-millisecond seq (one key)
test('B-292 row 1: two stamps at ms 1000 on one key, then a backward step to 900 on that key -> the 900 stamp has a seq that no earlier stamp for the key had', async () => {
  const { report } = reporter()

  const first = await report('a-1', 1000)
  const second = await report('a-1', 1000)
  const backward = await report('a-1', 900)

  expect(first.seq).toBeUndefined()
  expect(typeof second.seq).toBe('number')
  expect(backward.at).toBe(900)
  expect(typeof backward.seq).toBe('number')
  const earlier = [first.seq, second.seq]
  expect(`backward seq ${String(backward.seq)} is reused from earlier seqs ${JSON.stringify(earlier)}: ${earlier.includes(backward.seq)}`).toBe(
    `backward seq ${String(backward.seq)} is reused from earlier seqs ${JSON.stringify(earlier)}: false`,
  )
})

// ---- B-293 ----
// Scenario: a backward clock step on a different key never reuses an earlier seq
test('B-293 row 1: key A collides at ms 1000, then key B stamps a backward step to 900 -> key B seq differs from the seq key A got', async () => {
  const { report } = reporter()

  const aFirst = await report('a-1', 1000)
  const aSecond = await report('a-1', 1000)
  const bBackward = await report('b-1', 900)

  expect(aFirst.seq).toBeUndefined()
  expect(typeof aSecond.seq).toBe('number')
  expect(bBackward.at).toBe(900)
  expect(typeof bBackward.seq).toBe('number')
  expect(`key B seq ${String(bBackward.seq)} equals key A seq ${String(aSecond.seq)}: ${bBackward.seq === aSecond.seq}`).toBe(
    `key B seq ${String(bBackward.seq)} equals key A seq ${String(aSecond.seq)}: false`,
  )
})

// ---- B-294 ----
// Scenario: the first stamp at a new millisecond carries no seq (plain ids)
test('B-294 row 1: the first stamp at a new millisecond on a key -> its message has the clock time and no seq', async () => {
  const { report } = reporter()

  const first = await report('a-1', 1000)
  const later = await report('a-2', 1001)

  expect(first.at).toBe(1000)
  expect(first.seq).toBeUndefined()
  expect(later.at).toBe(1001)
  expect(later.seq).toBeUndefined()
})

// ---- B-295 ----
// Scenario: same-millisecond collisions on one key return increasing seqs
test('B-295 row 1: three stamps at ms 1000 on one key -> the second and third have seqs, the third larger than the second', async () => {
  const { report } = reporter()

  const first = await report('a-1', 1000)
  const second = await report('a-1', 1000)
  const third = await report('a-1', 1000)

  expect(first.seq).toBeUndefined()
  expect(typeof second.seq).toBe('number')
  expect(typeof third.seq).toBe('number')
  expect(third.seq as number).toBeGreaterThan(second.seq as number)
})
