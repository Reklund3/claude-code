// Input-space tests for the 5-hour usage reset countdown in the Pipeline flow
// pane's header ("5h reset <time>" beside the usage figure): U-02 (the weekly
// winner keeps the countdown), U-08 (missing or invalid reset input hides it),
// U-09 (width and surface decide whether the text shows), U-15 (early exits
// cancel the armed wake), U-16 (one invalidation per state change), U-17 (the
// reset timestamp must be a strict ISO 8601 instant), U-18 (permissive
// timestamps no longer show a countdown), U-21 (clock reads per pane draw) and
// U-22 (a pane too narrow for any countdown arms no wake).
//
// Written before the implementation exists. Rows the contract marks "Today:
// passes" are regression guards; the others fail until the fix is built, either
// by an assertion on the contract's outcome or on a member the fix creates
// (`usage.generation()`, the exported `parseReset`).
//
// Two layers, as the contract names them:
//   - pane: the real mod through `register`, drawn with `drawPane`, with doubles
//     beneath it for the engine (hooks/harness.ts) and the hook clock
//     (`mock.clock`). `$.session.usage()` answers the rate limits the row gives,
//     so the mod seeds them at session.start. `ui.invalidate` is a stub that counts
//     the `ui.render` invalidations (it does not redraw), and a pass-through hook
//     on `clock.now`, registered before `mock.clock`, counts the clock reads.
//   - unit: `createUsage` and `parseReset` from ./usage, with fake ports that are
//     recording doubles: `after` and `every` return a timer whose `cancel` is
//     recorded, `invalidate` and `now` calls are counted, and `now` is controllable.
//
// `parseReset` and `usage.generation` do not exist yet. `parseReset` is read off
// the module namespace, so a missing export does not stop this file from loading;
// `usage` is held as `any`, so the missing member fails at runtime, naming it.
//
// Every Examples row is its own test, named `U-nn row <n>: <row>`, so a failing
// row names itself in the runner's output.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, findKey, paneProps, start, textOf } from './harness'
import { createUsage } from './usage'
import * as usageModule from './usage'

// The hook clock reads T0; R is the reset the background gives.
const T0 = Date.parse('2026-12-14T13:36:30.000Z')
const R_TEXT = '2026-12-14T15:00:00.000Z'
const R = Date.parse(R_TEXT)
const LATER_TEXT = '2026-12-14T15:30:00.000Z'
const COUNTDOWN = ' · 5h reset 1h 24m'
const PANE = 'flow'

const five = (percentUsed: number, resetsAt?: string) => ({
  kind: 'five_hour',
  percentUsed,
  ...(resetsAt === undefined ? {} : { resetsAt }),
})
const week = (percentUsed: number) => ({ kind: 'seven_day', percentUsed })

// ---- Pane layer ----

// The engine beneath the mod, with the rate limits the row gives. `h.nowCalls`
// counts every clock.now dispatch; `h.invalidations` every ui.render invalidation.
function world($: any, on: any, limits: any[]) {
  const h = baseHarness($, on)
  h.limits = limits
  h.invalidations = 0
  h.nowCalls = 0

  // First registered, so outermost: it sees every clock.now and passes it on to
  // the mocked clock beneath.
  on('clock.*', (_: any, e: any, next: any) => {
    if (next.event === 'clock.now') h.nowCalls += 1

    return next(e)
  })
  const clock = mock.clock(on, { now: T0 })

  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', (_: any, e: any) => {
    if (e.event === 'ui.render') h.invalidations += 1

    return { value: undefined }
  })
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: h.limits } }))
  on('agent.list', () => ({ value: [] }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', () => ({ value: undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))

  return { h, clock }
}

// The text of the usage header in document order: the figure, then the countdown.
// With the motion on, a terminal or desktop figure is drawn by the Client
// "usage-motion", read through `ui.drawn({ in })`.
async function headerOf(ui: any): Promise<string> {
  const header = findKey(await ui.drawn(), 'usage-header')
  if (header === undefined) return '(no usage header)'

  let out = ''
  for (const kid of Array.isArray(header.children) ? header.children : []) {
    if (kid !== null && typeof kid === 'object' && kid.props?.key === 'usage-motion') {
      out += textOf(await ui.drawn({ in: 'usage-motion' }))
    } else {
      out += textOf(kid)
    }
  }

  return out
}

// "the header contains X" / "does not contain X", with the header in the message.
const expectContains = (where: string, header: string, text: string, has: boolean) =>
  expect(`${where}: header "${header}" contains "${text}" = ${header.includes(text)}`).toBe(
    `${where}: header "${header}" contains "${text}" = ${has}`,
  )

// ---- U-02 ----
// Scenario Outline: The weekly winner keeps the countdown
const U02_ROWS: { five: number; week: number; label: string }[] = [
  { five: 42, week: 80, label: 'Week 80%' },
  { five: 42, week: 42, label: '5h 42%' },
  { five: 80, week: 42, label: '5h 80%' },
]

U02_ROWS.forEach((row, at) => {
  test(`U-02 row ${at + 1}: five_hour ${row.five}% and seven_day ${row.week}% -> the figure reads "${row.label}" and the header contains "${COUNTDOWN}"`, async ($, on) => {
    world($, on, [five(row.five, R_TEXT), week(row.week)])
    await start($)

    const ui = await drawPane($, 'terminal')
    const header = await headerOf(ui)
    expect(`figure = ${header.split(' · ')[0]}`).toBe(`figure = ${row.label}`)
    expectContains('terminal', header, COUNTDOWN, true)
  })
})

// ---- U-08 ----
// Scenario Outline: Missing or invalid reset input hides the countdown
const U08_ROWS: { says: string; limits: any[]; label: string }[] = [
  { says: 'five_hour 42% with no resetsAt', limits: [five(42)], label: '5h 42%' },
  { says: 'seven_day 42% only', limits: [week(42)], label: 'Week 42%' },
  { says: 'five_hour 42% with resetsAt "not a date"', limits: [five(42, 'not a date')], label: '5h 42%' },
  { says: 'five_hour 42% with resetsAt ""', limits: [five(42, '')], label: '5h 42%' },
]

U08_ROWS.forEach((row, at) => {
  test(`U-08 row ${at + 1}: ${row.says} -> the header shows "${row.label}", no "5h reset" and no invalidation from the countdown`, async ($, on) => {
    const { h, clock } = world($, on, row.limits)
    await start($)

    const ui = await drawPane($, 'terminal')
    const drawn = await headerOf(ui)
    const before = h.invalidations
    await clock.advance(120_000)
    const later = await headerOf(ui)

    for (const [where, header] of [['after the draw', drawn], ['after 120000 ms', later]]) {
      expect(`${where}: figure = ${header!.split(' · ')[0]}`).toBe(`${where}: figure = ${row.label}`)
      expectContains(where!, header!, '5h reset', false)
    }
    expect(`ui.render invalidations after the draw = ${h.invalidations - before}`).toBe('ui.render invalidations after the draw = 0')
  })
})

// ---- U-09 ----
// Scenario Outline: Width and surface decide whether the text shows
const U09_ROWS: { surface: string; columns: number; shows: boolean }[] = [
  { surface: 'terminal', columns: 31, shows: true },
  { surface: 'terminal', columns: 30, shows: false },
  { surface: 'desktop', columns: 31, shows: true },
  { surface: 'desktop', columns: 30, shows: false },
  { surface: 'mobile', columns: 24, shows: true },
  { surface: 'mobile', columns: 23, shows: false },
]

U09_ROWS.forEach((row, at) => {
  test(`U-09 row ${at + 1}: (${row.surface}) at ${row.columns} body columns -> the header ${row.shows ? 'contains' : 'does not contain'} "${COUNTDOWN}" and shows "5h 42%"`, async ($, on) => {
    world($, on, [five(42, R_TEXT)])
    await start($)

    const ui = await drawPane($, row.surface, paneProps(row.columns))
    const header = await headerOf(ui)
    expectContains(row.surface, header, COUNTDOWN, row.shows)
    expectContains(row.surface, header, '5h 42%', true)
  })
})

// ---- U-18 ----
// Scenario Outline: Permissive timestamps no longer show a countdown (fix 5)
// Drawn at 80 body columns. Today the first three rows still show a countdown;
// "1" depends on the engine's Date.parse (read the result in the run output).
const U18_ROWS = ['9999', '2027', '2026-12-15T15:00:00', '1']

U18_ROWS.forEach((value, at) => {
  test(`U-18 row ${at + 1}: five_hour 42% resets at "${value}" at 80 body columns -> the header shows "5h 42%" and no "5h reset"`, async ($, on) => {
    world($, on, [five(42, value)])
    await start($)

    const ui = await drawPane($, 'terminal', paneProps(80))
    const header = await headerOf(ui)
    expect(`figure = ${header.split(' · ')[0]}`).toBe('figure = 5h 42%')
    expectContains('terminal', header, '5h reset', false)
  })
})

// ---- U-21 ----
// Scenario Outline: Clock reads per pane draw (fix 7)
// Counted as clock.now dispatches between the end of session.start and the end of
// the mount: a draw reads the clock once, and only when something needs the time.
const U21_ROWS: { motion: boolean; reset: boolean; n: number }[] = [
  { motion: true, reset: true, n: 1 },
  { motion: false, reset: true, n: 1 },
  { motion: true, reset: false, n: 1 },
  { motion: false, reset: false, n: 0 },
]

U21_ROWS.forEach((row, at) => {
  test(
    `U-21 row ${at + 1}: motion ${row.motion ? 'on' : 'off'} and five_hour 42% ${row.reset ? 'resetting R' : 'with no reset'} -> exactly ${row.n} clock.now dispatches during one draw`,
    { options: { motion: row.motion } },
    async ($, on) => {
      const { h } = world($, on, [five(42, row.reset ? R_TEXT : undefined)])
      await start($)

      const before = h.nowCalls
      await drawPane($, 'terminal')
      expect(`clock.now dispatches during the draw = ${h.nowCalls - before}`).toBe(`clock.now dispatches during the draw = ${row.n}`)
    },
  )
})

// ---- U-22 ----
// Scenario Outline: A pane too narrow for any countdown arms no wake (fix 8)
// The clock moves to the next displayed minute (30000 ms from T0). The shortest
// text, "5h reset 1m", needs 27 columns on terminal and 20 on mobile.
const U22_ROWS: { surface: string; columns: number; wakes: boolean }[] = [
  { surface: 'terminal', columns: 27, wakes: true },
  { surface: 'terminal', columns: 26, wakes: false },
  { surface: 'mobile', columns: 20, wakes: true },
  { surface: 'mobile', columns: 19, wakes: false },
]

U22_ROWS.forEach((row, at) => {
  test(`U-22 row ${at + 1}: (${row.surface}) at ${row.columns} body columns after 30000 ms -> ${row.wakes ? 'the pane is invalidated by the countdown wake' : 'no ui.render invalidation has come from the countdown'}`, async ($, on) => {
    const { h, clock } = world($, on, [five(42, R_TEXT)])
    await start($)

    await drawPane($, row.surface, paneProps(row.columns))
    const before = h.invalidations
    await clock.advance(30_000)

    const seen = h.invalidations - before
    expect(`(${row.surface}) ui.render invalidations from the countdown = ${seen > 0 ? 'some' : 0}`).toBe(
      `(${row.surface}) ui.render invalidations from the countdown = ${row.wakes ? 'some' : 0}`,
    )
  })
})

// ---- Unit layer ----

// Fake ports. Every timer is recorded with its kind, delay and whether it was
// cancelled. `time` is what `now` answers; `limits` is what `usage()` answers.
function fakePorts(time = T0) {
  const f: any = { time, nowCalls: 0, invalidations: 0, timers: [] as any[], limits: [] as any[] }
  const timer = (kind: string) => (ms: number, fn: () => void) => {
    const t: any = { kind, ms, fn, cancelled: false, cancel: () => { t.cancelled = true } }
    f.timers.push(t)

    return t
  }
  f.ports = {
    now: async () => {
      f.nowCalls += 1

      return f.time
    },
    after: timer('after'),
    every: timer('every'),
    invalidate: () => { f.invalidations += 1 },
    usage: async () => ({ rateLimits: f.limits }),
    resolve: () => ({ Box: 'Box', Text: 'Text', Image: 'Image', Client: 'Client' }),
  }
  // The wakes `after` armed, in order.
  f.wakes = () => f.timers.filter((t: any) => t.kind === 'after')

  return f
}

const TERMINAL_40 = { surface: 'terminal', props: { bodyColumns: 40 } }

// ---- U-15 ----
// Scenario Outline: Early exits cancel the armed wake (fix 2)
// A draw at T0 armed wake W; then the event; then W is cancelled. The measurement
// row is followed by the draw its invalidation causes (the engine redraws the
// pane): the contract places the no-current-usage exit in the draw.
const U15_ROWS: { event: string; run: (usage: any, f: any) => Promise<void> }[] = [
  {
    event: 'a draw with the current generation completes with the time R',
    run: async (usage, f) => {
      f.time = R
      await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => R })
    },
  },
  {
    event: 'a draw with the current generation completes with a refused clock reading',
    run: async (usage, f) => {
      await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => undefined })
    },
  },
  {
    event: 'a measurement arrives with five_hour percentUsed NaN and resetsAt still R',
    run: async (usage, f) => {
      await usage.measure(f.ports, { rateLimits: [five(NaN, R_TEXT)] })
      await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 })
    },
  },
]

U15_ROWS.forEach((row, at) => {
  test(`U-15 row ${at + 1}: ${row.event} -> the armed wake W is cancelled`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(false, PANE)
    f.limits = [five(42, R_TEXT)]
    await usage.seed(f.ports)

    // A draw at T0 arms W.
    await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 })
    const armed = f.wakes().filter((t: any) => !t.cancelled)
    expect(`wakes armed by the draw at T0 = ${armed.length}`).toBe('wakes armed by the draw at T0 = 1')
    const wake = armed[0]

    await row.run(usage, f)
    expect(`W cancelled = ${wake.cancelled}`).toBe('W cancelled = true')
  })
})

// ---- U-16 ----
// Scenario Outline: One invalidation per state change (fix 4)
// "motion on" row: the usage is seeded (a seed never animates), then a
// measurement raises it.
type Limits = any[]
const U16_ROWS: { before: string; after: string; seeded: Limits; measured: Limits; motion: boolean; n: number }[] = [
  { before: 'five_hour 42% reset R', after: 'five_hour 50% reset 15:30Z (motion off)', seeded: [five(42, R_TEXT)], measured: [five(50, LATER_TEXT)], motion: false, n: 1 },
  { before: 'five_hour 42% reset R', after: 'five_hour 50% reset 15:30Z (motion on)', seeded: [five(42, R_TEXT)], measured: [five(50, LATER_TEXT)], motion: true, n: 1 },
  { before: 'five_hour 42% reset R', after: 'five_hour 42% reset 15:30Z', seeded: [five(42, R_TEXT)], measured: [five(42, LATER_TEXT)], motion: false, n: 1 },
  { before: 'five_hour 42% reset R', after: 'five_hour 42% reset R', seeded: [five(42, R_TEXT)], measured: [five(42, R_TEXT)], motion: false, n: 0 },
  { before: 'five_hour NaN reset R', after: 'five_hour NaN reset 15:30Z', seeded: [five(NaN, R_TEXT)], measured: [five(NaN, LATER_TEXT)], motion: false, n: 0 },
  { before: 'five_hour 42% reset R', after: 'no rate limits', seeded: [five(42, R_TEXT)], measured: [], motion: false, n: 1 },
]

U16_ROWS.forEach((row, at) => {
  test(`U-16 row ${at + 1}: seeded with ${row.before}, then a measurement with ${row.after} -> exactly ${row.n} invalidations follow`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(row.motion, PANE)
    f.limits = row.seeded
    await usage.seed(f.ports)

    const before = f.invalidations
    await usage.measure(f.ports, { rateLimits: row.measured })
    expect(`invalidations after the measurement = ${f.invalidations - before}`).toBe(`invalidations after the measurement = ${row.n}`)
  })
})

// ---- U-17 ----
// Scenario Outline: The reset timestamp must be a strict ISO 8601 instant (fix 5)
// parseReset is read off the module namespace: it is not exported yet.
const NOON = Date.UTC(2026, 11, 14, 15)
const U17_ROWS: { value: unknown; shown: string; result: number | undefined }[] = [
  { value: '2026-12-14T15:00:00Z', shown: '"2026-12-14T15:00:00Z"', result: NOON },
  { value: '2026-12-14T15:00:00.000Z', shown: '"2026-12-14T15:00:00.000Z"', result: NOON },
  { value: '2026-12-14T15:00:00.5Z', shown: '"2026-12-14T15:00:00.5Z"', result: NOON + 500 },
  { value: '2026-12-14T15:00:00.123456Z', shown: '"2026-12-14T15:00:00.123456Z"', result: NOON + 123 },
  { value: '2026-12-14T16:00:00+01:00', shown: '"2026-12-14T16:00:00+01:00"', result: NOON },
  { value: '2026-12-14T10:00:00-05:00', shown: '"2026-12-14T10:00:00-05:00"', result: NOON },
  { value: '2026-12-14T15:00Z', shown: '"2026-12-14T15:00Z"', result: NOON },
  { value: undefined, shown: 'undefined', result: undefined },
  { value: 1797000000000, shown: '1797000000000 (a number)', result: undefined },
  { value: '', shown: '""', result: undefined },
  { value: '9999', shown: '"9999"', result: undefined },
  { value: '2027', shown: '"2027"', result: undefined },
  { value: '1', shown: '"1"', result: undefined },
  { value: '2026-12-14', shown: '"2026-12-14"', result: undefined },
  { value: '2026-12-14T15:00:00', shown: '"2026-12-14T15:00:00"', result: undefined },
  { value: '2026-12-14T15Z', shown: '"2026-12-14T15Z"', result: undefined },
  { value: '2026-12-14 15:00:00Z', shown: '"2026-12-14 15:00:00Z"', result: undefined },
  { value: '2026-12-14t15:00:00z', shown: '"2026-12-14t15:00:00z"', result: undefined },
  { value: '2026-12-14T15:00:00+0100', shown: '"2026-12-14T15:00:00+0100"', result: undefined },
  { value: '2026-12-14T15:00:00+01', shown: '"2026-12-14T15:00:00+01"', result: undefined },
  { value: '+002026-12-14T15:00:00Z', shown: '"+002026-12-14T15:00:00Z"', result: undefined },
  { value: '2026-12-14T15:00:00.Z', shown: '"2026-12-14T15:00:00.Z"', result: undefined },
  { value: ' 2026-12-14T15:00:00Z', shown: '" 2026-12-14T15:00:00Z"', result: undefined },
  { value: '2026-13-01T00:00:00Z', shown: '"2026-13-01T00:00:00Z"', result: undefined },
]

U17_ROWS.forEach((row, at) => {
  test(`U-17 row ${at + 1}: parseReset(${row.shown}) -> ${row.result === undefined ? 'undefined' : row.result}`, () => {
    const got = (usageModule as any).parseReset(row.value)
    expect(`parseReset(${row.shown}) = ${got}`).toBe(`parseReset(${row.shown}) = ${row.result}`)
  })
})
