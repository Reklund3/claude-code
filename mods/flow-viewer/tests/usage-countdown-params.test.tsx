// Input-space tests for the 5-hour usage reset countdown in the Pipeline flow
// pane's header ("5h reset <time>" beside the usage figure): U-02 (the weekly
// winner keeps the countdown), U-08 (missing or invalid reset input hides it),
// U-09 (width and surface decide whether the text shows), U-15 (draw exits and
// usage clearing leave the armed wake alone, or cancel it), U-16 (one
// invalidation per state change), U-17 (the reset timestamp is an RFC 3339
// instant), U-18 (permissive timestamps show no countdown), U-21 (clock reads
// per pane draw), U-22 (a pane too narrow for any countdown arms no wake), U-23
// (a close during an in-flight pane draw arms no wake), U-27 (reopening during
// ship motion shows the still image), U-28 (an unloaded pane's wake fires once
// and arms nothing), U-29 (draws in one displayed minute share one wake), U-30 (replacing a wake),
// U-31 (only the 5-hour window supplies the countdown), U-32 (duplicate 5-hour
// entries) and U-33 (a pane that narrows after a wide draw).
//
// Written before the implementation exists. Rows the contract marks "Today:
// passes" are regression guards; the others fail until the fix is built, either
// by an assertion on the contract's outcome or on a member the fix creates
// (`usage.open`; the exported `parseReset` and `usage.generation` exist from the
// first round).
//
// Two layers, as the contract names them:
//   - pane: the real mod through `register`, drawn with `drawPane`, with doubles
//     beneath it for the engine (hooks/harness.ts) and the hook clock
//     (`mock.clock`). `$.session.usage()` answers the rate limits the row gives,
//     so the mod seeds them at session.start. `ui.invalidate` is a stub that counts
//     the `ui.render` invalidations (it does not redraw), and a pass-through hook
//     on `clock.now`, registered before `mock.clock`, counts the clock reads and,
//     when a test sets `h.holdClock`, holds each read on `h.gate` (U-23).
//   - unit: `createUsage` and `parseReset` from ./usage, with fake ports that are
//     recording doubles: `after` and `every` return a timer whose `cancel` is
//     recorded, `invalidate` and `now` calls are counted, and `now` is controllable.
//
// `usage.open` does not exist yet. `usage` is held as `any`, so the missing member
// fails at runtime, naming it.
//
// Every Examples row is its own test, named `U-nn row <n>: <row>`, so a failing
// row names itself in the runner's output.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, findKey, paneProps, start, textOf } from './harness'
import { createUsage } from '../hooks/usage'
import * as usageModule from '../hooks/usage'
import { shipImage } from '../hooks/usage-ship'

// The hook clock reads T0; R is the reset the background gives.
const T0 = Date.parse('2026-12-14T13:36:30.000Z')
const R_TEXT = '2026-12-14T15:00:00.000Z'
const R = Date.parse(R_TEXT)
const LATER_TEXT = '2026-12-14T15:30:00.000Z'
const COUNTDOWN = ' · 5h reset 1h 24m'
const R_LATER = LATER_TEXT
const PANE = 'flow'

const five = (percentUsed: number, resetsAt?: string) => ({
  kind: 'five_hour',
  percentUsed,
  ...(resetsAt === undefined ? {} : { resetsAt }),
})
const week = (percentUsed: number) => ({ kind: 'seven_day', percentUsed })
const weekAt = (percentUsed: number, resetsAt: string) => ({ kind: 'seven_day', percentUsed, resetsAt })
const spendAt = (percentUsed: number, resetsAt: string) => ({ kind: 'spend_limit', percentUsed, resetsAt })

// ---- Pane layer ----

// The engine beneath the mod, with the rate limits the row gives. `h.nowCalls`
// counts every clock.now dispatch; `h.invalidations` every ui.render invalidation.
function world($: any, on: any, limits: any[]) {
  const h = baseHarness($, on)
  h.limits = limits
  h.invalidations = 0
  h.nowCalls = 0
  // U-23: once `h.holdClock` is set (after `start`), every clock.now waits on
  // `h.gate` before it goes on; `h.held` counts the reads held so far.
  h.holdClock = false
  h.held = 0
  h.gate = undefined

  // First registered, so outermost: it sees every clock.now and passes it on to
  // the mocked clock beneath.
  on('clock.*', async (_: any, e: any, next: any) => {
    if (next.event === 'clock.now') {
      h.nowCalls += 1
      if (h.holdClock) {
        h.held += 1
        await h.gate
      }
    }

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
// Scenario Outline: Permissive timestamps show no countdown (fix 5)
// Drawn at 80 body columns. "2026-12-15" is a date-only form that Date.parse
// reads as UTC midnight by spec (10h 24m ahead of T0): only the validator can
// hide it.
const U18_ROWS = ['9999', '2027', '2026-12-15T15:00:00', '2026-12-15']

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

// ---- U-23 ----
// Scenario Outline: A close during an in-flight pane draw arms no wake (gap 1)
// Motion is on (the option's default). The pane is open and the draw's clock read
// is held on a gate; a draw has started; the step; the read is released, the draw
// finishes and the clock advances 30000 ms. Row 2 is the control that lets row 1
// fail: with nothing else, the draw arms the wake and the countdown invalidates.
const U23_ROWS: { step: string; closes: boolean; n: string }[] = [
  { step: 'the person runs the command and it closes', closes: true, n: '0' },
  { step: 'nothing else happens', closes: false, n: 'some' },
]

// Waits, in real time, until `done()` holds: the draw reaches its held read.
async function until(done: () => boolean) {
  for (let tries = 0; tries < 200 && !done(); tries += 1) await new Promise(resolve => (globalThis as any).setTimeout(resolve, 1))
}

U23_ROWS.forEach((row, at) => {
  test(`U-23 row ${at + 1}: a draw is in flight with its clock read held and ${row.step} -> the countdown produced ${row.n} ui.render invalidations`, async ($, on) => {
    const { h, clock } = world($, on, [five(42, R_TEXT)])
    await start($)
    await h.run()
    expect(`panes open = ${h.opens.length}`).toBe('panes open = 1')

    // From here on every clock read waits on the gate.
    let release: () => void = () => {}
    h.gate = new Promise<void>(resolve => { release = resolve })
    h.holdClock = true

    // The mount does not settle until the draw finishes: it is not awaited yet.
    const mounting = drawPane($, 'terminal', paneProps(40))
    await until(() => h.held > 0)
    expect(`clock reads held by the draw = ${h.held > 0 ? 'some' : 0}`).toBe('clock reads held by the draw = some')

    if (row.closes) {
      await h.run()
      expect(`panes closed = ${h.closes.length}`).toBe('panes closed = 1')
    }

    release()
    const ui = await mounting
    await ui.drawn()

    const before = h.invalidations
    await clock.advance(30_000)
    const seen = h.invalidations - before
    expect(`ui.render invalidations from the countdown = ${seen > 0 ? 'some' : seen}`).toBe(
      `ui.render invalidations from the countdown = ${row.n}`,
    )
  })
})

// ---- U-31 ----
// Scenario Outline: Only the 5-hour window supplies the countdown (gap 4)
// `measured`: a measurement raised after the seed, with the pane drawn after it
// (row 1); the other rows are drawn at once.
const U31_ROWS: { says: string; limits: any[]; measured?: any[]; header: string }[] = [
  {
    says: 'five_hour 42% reset R and seven_day 30%, then a measurement of five_hour 42% reset R and seven_day 80%',
    limits: [five(42, R_TEXT), week(30)],
    measured: [five(42, R_TEXT), week(80)],
    header: `Week 80%${COUNTDOWN}`,
  },
  { says: 'five_hour 42% with no reset and seven_day 80% with resetsAt R', limits: [five(42), weekAt(80, R_TEXT)], header: 'Week 80%' },
  { says: 'five_hour 42% with no reset and spend_limit 90% with resetsAt R', limits: [five(42), spendAt(90, R_TEXT)], header: '5h 42%' },
  { says: 'spend_limit 90% with resetsAt R only', limits: [spendAt(90, R_TEXT)], header: '(no usage header)' },
]

U31_ROWS.forEach((row, at) => {
  test(`U-31 row ${at + 1}: ${row.says} -> the header reads "${row.header}"${row.header.includes('5h reset') ? '' : ' and has no "5h reset"'}`, async ($, on) => {
    const { h } = world($, on, row.limits)
    on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
    await start($)

    if (row.measured) {
      const before = h.invalidations
      await $.session.measure({ context: { window: 200000 }, rateLimits: row.measured, changed: ['rateLimits'] })
      expect(`ui.render invalidations from the measurement = ${h.invalidations - before}`).toBe('ui.render invalidations from the measurement = 1')
    }

    const ui = await drawPane($, 'terminal')
    const header = await headerOf(ui)
    expect(`header = ${header}`).toBe(`header = ${row.header}`)
    expectContains('terminal', header, '5h reset', row.header.includes('5h reset'))
  })
})

// ---- U-32 ----
// Scenario Outline: Duplicate 5-hour entries (D2, gap 5)
// The reset comes from the five_hour entry with the highest finite percentage; on
// a tie, the later entry in the list (the entry selectedUsage's rule picks). Drawn
// at 40 columns: the longest text, "Week 80% · 5h reset 1h 54m" and the ship, fit.
const U32_ROWS: { says: string; limits: any[]; header: string }[] = [
  { says: 'five 42% reset R, five 50% reset R_LATER', limits: [five(42, R_TEXT), five(50, R_LATER)], header: '5h 50% · 5h reset 1h 54m' },
  { says: 'five 50% reset R_LATER, five 42% reset R', limits: [five(50, R_LATER), five(42, R_TEXT)], header: '5h 50% · 5h reset 1h 54m' },
  { says: 'five 50% no reset, five 42% reset R', limits: [five(50), five(42, R_TEXT)], header: '5h 50%' },
  { says: 'five 50% reset "not a date", five 42% reset R', limits: [five(50, 'not a date'), five(42, R_TEXT)], header: '5h 50%' },
  { says: 'five 42% reset R, five 42% reset R_LATER', limits: [five(42, R_TEXT), five(42, R_LATER)], header: '5h 42% · 5h reset 1h 54m' },
  { says: 'five 42% reset R_LATER, five 42% reset R', limits: [five(42, R_LATER), five(42, R_TEXT)], header: '5h 42% · 5h reset 1h 24m' },
  { says: 'five NaN reset R_LATER, five 42% reset R', limits: [five(NaN, R_LATER), five(42, R_TEXT)], header: '5h 42% · 5h reset 1h 24m' },
  { says: 'five 42% reset R, five 50% reset R_LATER, seven_day 80%', limits: [five(42, R_TEXT), five(50, R_LATER), week(80)], header: 'Week 80% · 5h reset 1h 54m' },
]

U32_ROWS.forEach((row, at) => {
  test(`U-32 row ${at + 1}: ${row.says} -> the header reads "${row.header}"${row.header.includes('5h reset') ? '' : ' and has no "5h reset"'}`, async ($, on) => {
    world($, on, row.limits)
    await start($)

    const ui = await drawPane($, 'terminal', paneProps(40))
    const header = await headerOf(ui)
    expect(`header = ${header}`).toBe(`header = ${row.header}`)
  })
})

// ---- U-33 ----
// Scenario: A pane that narrows after a wide draw (gap 9)
// The wide draw's wake stays; a narrow draw hides the text and neither cancels
// nor arms; the wake fires once; after that, nothing wakes while even
// "5h reset 1m" cannot fit (27 columns on terminal).
test('U-33 A pane that narrows after a wide draw: the wake fires once and then nothing wakes', async ($, on) => {
  const { h, clock } = world($, on, [five(42, R_TEXT)])
  await start($)

  const wide = await drawPane($, 'terminal', paneProps(40))
  expectContains('terminal at 40 columns', await headerOf(wide), COUNTDOWN, true)
  await wide.unmount()

  const narrow = await drawPane($, 'terminal', paneProps(26))
  const header = await headerOf(narrow)
  expect(`figure at 26 columns = ${header.split(' · ')[0]}`).toBe('figure at 26 columns = 5h 42%')
  expectContains('terminal at 26 columns', header, '5h reset', false)

  const before = h.invalidations
  await clock.advance(30_000)
  expect(`pane invalidations from the wake at 30000 ms = ${h.invalidations - before}`).toBe('pane invalidations from the wake at 30000 ms = 1')

  await narrow.unmount()
  const again = await drawPane($, 'terminal', paneProps(26))
  expectContains('terminal at 26 columns', await headerOf(again), '5h reset', false)
  const settled = h.invalidations
  await clock.advance(60_000)
  expect(`pane invalidations from the countdown after that = ${h.invalidations - settled}`).toBe('pane invalidations from the countdown after that = 0')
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
// Scenario Outline: Draw exits and usage clearing (D1)
// A draw at T0 armed wake W; then the event. A draw's early exit (an expired
// reset, a refused clock reading) does not cancel W; a measurement that clears
// the reset does. `ports.after` is called exactly once in total in every row (W's
// arming draw). Row 3 holds the draw's clock read on a promise: the measurement
// arrives while the read is held, then the read answers T0.
const U15_ROWS: { event: string; cancelled: boolean; result: string; run: (usage: any, f: any) => Promise<any> }[] = [
  {
    event: 'a draw with the current generation completes with the time R',
    cancelled: false,
    result: 'a header without "5h reset"',
    run: (usage, f) => usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => R }),
  },
  {
    event: 'a draw with the current generation completes with a refused clock reading',
    cancelled: false,
    result: 'a header without "5h reset"',
    run: (usage, f) => usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => undefined }),
  },
  {
    event: 'a draw starts, a measurement with no rate limits arrives while its clock read is held, then the read answers T0',
    cancelled: true,
    result: 'null',
    run: async (usage, f) => {
      let release: (time: number) => void = () => {}
      const held = new Promise<number>(resolve => { release = resolve })
      const drawing = usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: () => held })
      await usage.measure(f.ports, { rateLimits: [] })
      release(T0)

      return drawing
    },
  },
]

// What a draw's result is, as a label: null, no usage header, or the header with
// or without the countdown text.
function resultOf(tree: any): string {
  if (tree === null) return 'null'
  const header = findKey(tree, 'usage-header')
  if (header === undefined) return 'no usage-header'

  return textOf(header).includes('5h reset') ? 'a header with "5h reset"' : 'a header without "5h reset"'
}

U15_ROWS.forEach((row, at) => {
  test(`U-15 row ${at + 1}: ${row.event} -> the armed wake W ${row.cancelled ? 'is cancelled' : 'is not cancelled'}, the result is ${row.result} and ports.after is called once in total`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(false, PANE)
    f.limits = [five(42, R_TEXT)]
    await usage.seed(f.ports)

    // A draw at T0 arms W.
    await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 })
    const armed = f.wakes().filter((t: any) => !t.cancelled)
    expect(`wakes armed by the draw at T0 = ${armed.length}`).toBe('wakes armed by the draw at T0 = 1')
    const wake = armed[0]

    const got = await row.run(usage, f)
    expect(`W cancelled = ${wake.cancelled}`).toBe(`W cancelled = ${row.cancelled}`)
    expect(`the draw's result = ${resultOf(got)}`).toBe(`the draw's result = ${row.result}`)
    expect(`ports.after calls in total = ${f.wakes().length}`).toBe('ports.after calls in total = 1')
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
  { before: 'five_hour NaN reset R', after: 'five_hour NaN reset 15:30Z: an entry with no finite percentage supplies no reset', seeded: [five(NaN, R_TEXT)], measured: [five(NaN, LATER_TEXT)], motion: false, n: 0 },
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
// Scenario Outline: The reset timestamp is an RFC 3339 instant (F7)
// parseReset is read off the module namespace.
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
  { value: '2026-12-14t15:00:00z', shown: '"2026-12-14t15:00:00z"', result: NOON },
  { value: '2026-12-14T15:00:00+0100', shown: '"2026-12-14T15:00:00+0100"', result: undefined },
  { value: '2026-12-14T15:00:00+01', shown: '"2026-12-14T15:00:00+01"', result: undefined },
  { value: '+002026-12-14T15:00:00Z', shown: '"+002026-12-14T15:00:00Z"', result: undefined },
  { value: '2026-12-14T15:00:00.Z', shown: '"2026-12-14T15:00:00.Z"', result: undefined },
  { value: ' 2026-12-14T15:00:00Z', shown: '" 2026-12-14T15:00:00Z"', result: undefined },
  { value: '2026-13-01T00:00:00Z', shown: '"2026-13-01T00:00:00Z"', result: undefined },
  // Added with the RFC 3339 revision: T and Z in any case, real calendar days,
  // clock fields and offsets in range, four-digit years from 0100.
  { value: '2026-12-14T15:00:00z', shown: '"2026-12-14T15:00:00z"', result: NOON },
  { value: '2026-12-14t15:00:00+01:00', shown: '"2026-12-14t15:00:00+01:00"', result: Date.UTC(2026, 11, 14, 14) },
  { value: '2028-02-29T15:00:00Z', shown: '"2028-02-29T15:00:00Z"', result: Date.UTC(2028, 1, 29, 15) },
  { value: '2026-02-29T15:00:00Z', shown: '"2026-02-29T15:00:00Z"', result: undefined },
  { value: '2026-02-31T15:00:00Z', shown: '"2026-02-31T15:00:00Z"', result: undefined },
  { value: '2026-04-31T15:00:00Z', shown: '"2026-04-31T15:00:00Z"', result: undefined },
  { value: '2026-00-10T15:00:00Z', shown: '"2026-00-10T15:00:00Z"', result: undefined },
  { value: '2026-12-00T15:00:00Z', shown: '"2026-12-00T15:00:00Z"', result: undefined },
  { value: '2026-12-14T24:00:00Z', shown: '"2026-12-14T24:00:00Z"', result: undefined },
  { value: '2026-12-14T15:60:00Z', shown: '"2026-12-14T15:60:00Z"', result: undefined },
  { value: '2026-12-14T15:00:60Z', shown: '"2026-12-14T15:00:60Z"', result: undefined },
  { value: '2026-12-14T15:00:00+24:00', shown: '"2026-12-14T15:00:00+24:00"', result: undefined },
  { value: '2026-12-14T15:00:00+01:60', shown: '"2026-12-14T15:00:00+01:60"', result: undefined },
  { value: '0026-12-14T15:00:00Z', shown: '"0026-12-14T15:00:00Z"', result: undefined },
]

U17_ROWS.forEach((row, at) => {
  test(`U-17 row ${at + 1}: parseReset(${row.shown}) -> ${row.result === undefined ? 'undefined' : row.result}`, () => {
    const got = (usageModule as any).parseReset(row.value)
    expect(`parseReset(${row.shown}) = ${got}`).toBe(`parseReset(${row.shown}) = ${row.result}`)
  })
})

// ---- U-27 ----
// Scenario Outline: Reopening during ship motion shows the still image (D3)
// Motion is on, "terminal" posted mayAnimate true, and five_hour rose from 40% to
// 42%: one `every` timer is the frame timer. The sequence, then a draw of
// "terminal" at T0 + 300. Today `usage.open` is missing.
const U27_ROWS: { sequence: string; run: (usage: any) => void }[] = [
  { sequence: 'usage.close() and then usage.open() run', run: usage => { usage.close(); usage.open() } },
  { sequence: 'usage.open() runs while the close has not finished (F3 race)', run: usage => { usage.open() } },
]

U27_ROWS.forEach((row, at) => {
  test(`U-27 row ${at + 1}: ${row.sequence}, then a draw of "terminal" at T0 + 300 -> the frame timer is cancelled, the ship shows shipImage(42, 0) and a later mayAnimate-true message starts no frame timer`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(true, PANE)
    const frameTimers = () => f.timers.filter((t: any) => t.kind === 'every')

    await usage.measure(f.ports, { rateLimits: [five(40)] })
    await usage.message(f.ports, { requestId: PANE, surface: 'terminal', data: { mayAnimate: true } })
    await usage.measure(f.ports, { rateLimits: [five(42)] })
    expect(`frame timers started by the rise = ${frameTimers().length}`).toBe('frame timers started by the rise = 1')
    const frames = frameTimers()[0]

    row.run(usage)
    const tree = await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 + 300 })
    expect(`frame timer cancelled = ${frames.cancelled}`).toBe('frame timer cancelled = true')

    const still = shipImage(42, 0) as { rgba: string }
    const ship = findKey(tree, 'usage-ship')
    expect(`ship image = ${ship?.props?.source?.rgba === still.rgba ? 'shipImage(42, 0)' : 'not shipImage(42, 0)'}`).toBe('ship image = shipImage(42, 0)')

    await usage.message(f.ports, { requestId: PANE, surface: 'terminal', data: { mayAnimate: true } })
    expect(`frame timers started in total = ${frameTimers().length}`).toBe('frame timers started in total = 1')
  })
})

// ---- U-28 ----
// Scenario: U-28 An unloaded pane's wake fires once and arms nothing (gap 2)
// Layer: unit. Today: passes (guard).
// Row 1 of the earlier outline (person-origin close) is dropped: the kit cannot
// raise one, and the mod's ui.close hook does not read e.origin, so a person
// close runs the same code that U-11, U-24 and U-25 drive with a plugin close.
// Given a draw at T0 armed wake W, and the pane is unloaded (no ui.close hook
// runs and usage.close() is not called), when W's callback fires, exactly one
// invalidation follows and ports.after was not called again.
test('U-28 An unloaded pane\'s wake fires once and arms nothing', async () => {
  const f = fakePorts()
  const usage: any = createUsage(false, PANE)
  f.limits = [five(42, R_TEXT)]
  await usage.seed(f.ports)
  await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 })
  expect(`wakes armed by the draw at T0 = ${f.wakes().length}`).toBe('wakes armed by the draw at T0 = 1')

  const invalidated = f.invalidations
  f.wakes()[0].fn()
  expect(`invalidations from W's callback = ${f.invalidations - invalidated}`).toBe('invalidations from W\'s callback = 1')
  expect(`ports.after calls in total = ${f.wakes().length}`).toBe('ports.after calls in total = 1')
})

// ---- U-29 ----
// Scenario Outline: Draws in one displayed minute share one wake (gap 3, F1)
// A draw on terminal at 40 columns at T0 armed W; a second draw completes within
// the same displayed minute (13:36:30 to 13:36:59.999 shows 1h 24m): ports.after
// was called once in total and W is not cancelled. Terminal at 26 columns cannot
// show even "5h reset 1m", so that draw neither arms nor cancels.
const U29_ROWS: { surface: string; columns: number; time: number; label: string }[] = [
  { surface: 'terminal', columns: 40, time: T0 + 10_000, label: 'T0 + 10000' },
  { surface: 'desktop', columns: 80, time: T0 + 10_000, label: 'T0 + 10000' },
  { surface: 'mobile', columns: 30, time: T0 + 29_999, label: 'T0 + 29999' },
  { surface: 'terminal', columns: 26, time: T0 + 10_000, label: 'T0 + 10000' },
]

U29_ROWS.forEach((row, at) => {
  test(`U-29 row ${at + 1}: a second draw on ${row.surface} at ${row.columns} columns completes at ${row.label} -> ports.after was called once in total and W is not cancelled`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(false, PANE)
    f.limits = [five(42, R_TEXT)]
    await usage.seed(f.ports)
    await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 })
    expect(`wakes armed by the first draw = ${f.wakes().length}`).toBe('wakes armed by the first draw = 1')
    const wake = f.wakes()[0]

    await usage.render(f.ports, { surface: row.surface, props: { bodyColumns: row.columns } }, { generation: usage.generation(), now: async () => row.time })
    expect(`ports.after calls in total = ${f.wakes().length}`).toBe('ports.after calls in total = 1')
    expect(`W cancelled = ${wake.cancelled}`).toBe('W cancelled = false')
  })
})

// ---- U-30 ----
// Scenario Outline: Replacing a wake (F1)
// W is due at the end of the displayed minute. R is 15:00:00. A draw at T0
// (13:36:30) reads 1h 23m 30s left, shows 1h 24m and is due at 13:37:00, 30000 ms
// away. A draw at T0 + 30000 (13:37:00) reads exactly 1h 23m left and is due at
// 13:38:00, 60000 ms away.
const U30_ROWS: { first: number; firstLabel: string; second: string; run: (usage: any, f: any) => Promise<void>; cancelled: boolean; due: number | undefined }[] = [
  {
    first: T0,
    firstLabel: 'T0',
    second: 'a draw completes at T0 + 30000 before W fired',
    run: async (usage, f) => { await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 + 30_000 }) },
    cancelled: true,
    due: 60_000,
  },
  {
    first: T0,
    firstLabel: 'T0',
    second: 'ports.after starts throwing and a draw completes at T0 + 30000',
    run: async (usage, f) => {
      f.ports.after = () => { throw new Error('the timer port refused') }
      await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 + 30_000 })
    },
    cancelled: false,
    due: undefined,
  },
  {
    first: T0 + 30_000,
    firstLabel: 'T0 + 30000',
    second: 'a late draw completes with the reading T0',
    run: async (usage, f) => { await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => T0 }) },
    cancelled: true,
    due: 30_000,
  },
]

U30_ROWS.forEach((row, at) => {
  test(`U-30 row ${at + 1}: a draw at ${row.firstLabel} armed W, then ${row.second} -> W ${row.cancelled ? 'is cancelled' : 'is not cancelled'}${row.due === undefined ? '' : ` and a new wake is due in ${row.due} ms`}`, async () => {
    const f = fakePorts()
    const usage: any = createUsage(false, PANE)
    f.limits = [five(42, R_TEXT)]
    await usage.seed(f.ports)
    await usage.render(f.ports, TERMINAL_40, { generation: usage.generation(), now: async () => row.first })
    expect(`wakes armed by the first draw = ${f.wakes().length}`).toBe('wakes armed by the first draw = 1')
    const wake = f.wakes()[0]

    await row.run(usage, f)
    expect(`W cancelled = ${wake.cancelled}`).toBe(`W cancelled = ${row.cancelled}`)
    if (row.due !== undefined) {
      expect(`wakes armed in total = ${f.wakes().length}`).toBe('wakes armed in total = 2')
      expect(`the new wake is due in ${f.wakes()[1]?.ms} ms`).toBe(`the new wake is due in ${row.due} ms`)
    }
  })
})
