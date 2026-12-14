// Tests for the 5-hour usage reset countdown: U-01, U-03 to U-07, U-10 to U-14,
// U-19, U-20 and U-24 to U-26 of the "5-hour usage reset countdown" contract. The usage header
// shows "5h reset <time>" beside the usage figure, refreshes at each displayed
// minute boundary and when the reset timestamp changes, hides on missing,
// invalid or expired input and when too narrow, and holds no timer once the pane
// is closed.
//
// The contract's scenarios:
//   U-01 the countdown shows beside the 5-hour figure             (pane, guard)
//   U-03 it refreshes at the displayed minute boundary            (pane, guard)
//   U-04 a reset-only update at the same percentage redraws once  (pane, guard)
//   U-05 a reset-only update during ship motion keeps the motion  (unit, guard)
//   U-06 a rollover shows the new window's countdown              (pane, guard)
//   U-07 the countdown hides at expiry and stops waking           (pane, guard)
//   U-10 it appears when its text shrinks to fit                  (pane, guard)
//   U-11 close and reopen                                         (pane, guard)
//   U-12 a close during an in-flight draw arms no wake            (unit, fix 1;
//        revised: only `ports.after` is asserted, the pane path is U-23)
//   U-13 a stale draw leaves the reopened pane's wake alone       (unit, fix 1)
//   U-14 closing stops the ship's frame loop                      (unit, fix 1b)
//   U-19 a throwing timer port cannot break the draw              (unit, fix 6)
//   U-20 one clock read per draw                                  (unit, fix 7)
//   U-24 a refused close keeps the countdown running              (pane, F2)
//   U-25 a throwing inner close hook still cancels the timer      (pane, F5)
//   U-26 a close that finishes after a reopen leaves the new
//        pane's wake                                              (unit + pane, F3)
// U-02, U-08, U-09, U-15 to U-18, U-21 and U-22 (the input space) belong to
// usage-countdown-params.test.tsx.
//
// Two layers. The pane tests run through `register` with `drawPane`: the harness
// from hooks/harness.ts, a `ui.invalidate` stub beneath the mod that records the
// event of each call, `session.usage` and `session.measure` stubs, and
// `mock.clock` for the hook clock. A measurement is raised with
// `$.session.measure(...)`, which the mod's own hook sees before the stub answers.
// The unit tests call `createUsage` from ./usage with recording doubles for every
// port: `after` and `every` hand back a timer whose `cancel` is recorded, and the
// `now`, `after` and `invalidate` calls are counted.
//
// Reading the pane: the figure ("5h 42%") is drawn by the `usage-motion` Client,
// so a test reads it with `ui.drawn({ in: 'usage-motion' })`; the countdown is
// the Text beside it (" · 5h reset 1h 24m") in the `usage-header` Box. A direct
// `usage.render` returns the same tree (`{ type, props, children }`), which the
// harness readers (`findKey`, `textOf`) read as well.
//
// U-24 to U-26 need a hook beneath the mod on `ui.close` that refuses, throws or
// holds the close. The kit allows one `on('ui.close')` per module and the harness
// already registers its stub, so `world` takes a `close` callback and wraps the
// harness's own `ui.close` stub with it: the callback sees the event first and
// calls `stub()` to pass it on to the harness's stub.
//
// Written before the fixes exist: `usage.generation()`, the third `draw` argument
// of `usage.render`, a `close()` that stops the frame loop, `usage.open()` and the
// `close(generation)` argument are the parts that do not exist yet. Tests marked "guard" pass before the fixes and must keep
// passing; the rest fail until the fixes land. A test that does not need
// `usage.generation` itself reads it through `drawOf`, which falls back to 0 while
// the member is missing, so that it fails on its assertion and not on the missing
// member.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, findKey, paneProps, start, textOf } from './harness'
import { createUsage } from './usage'

// The hook clock reads T0 when a test starts; the 5-hour window resets at R.
const T0 = Date.parse('2026-12-14T13:36:30.000Z')
const R = '2026-12-14T15:00:00.000Z'
const R_LATER = '2026-12-14T15:30:00.000Z'
const PANE = 'flow'

const five = (percentUsed: number, resetsAt: string = R) => ({ kind: 'five_hour', percentUsed, resetsAt })

// ---- Pane layer ----

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h.limits` is what `session.usage` answers (the mod seeds from it
// at session.start); `h.invalidated` holds the event each `ui.invalidate` named.
// `close` stands in front of the harness's `ui.close` stub (one that refuses,
// throws or waits): it gets the event and `stub`, which passes the event on to
// the harness's own stub.
type CloseHook = (e: any, stub: () => any) => any

function world($: any, on: any, now: number = T0, limits: any[] = [five(42)], close?: CloseHook) {
  const wrapped = (event: string, ...rest: any[]) => {
    if (event !== 'ui.close' || close === undefined) return on(event, ...rest)
    const stub = rest[rest.length - 1]

    return on(event, ...rest.slice(0, -1), (ctx: any, e: any, next: any) => close(e, () => stub(ctx, e, next)))
  }
  const h: any = baseHarness($, wrapped)
  h.limits = limits
  h.invalidated = [] as string[]

  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', (_: any, e: any) => {
    h.invalidated.push(e.event)

    return { value: undefined }
  })
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: h.limits } }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', () => ({ value: undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  const clock = mock.clock(on, { now })

  return { h, clock }
}

// How many times the pane was invalidated so far.
const renders = (h: any) => h.invalidated.filter((event: string) => event === 'ui.render').length

// A measurement the engine raises: the mod's `session.measure` hook sees it.
function measure($: any, rateLimits: any[]) {
  return $.session.measure({ context: { window: 200000 }, rateLimits, changed: ['rateLimits'] })
}

// What the usage header of a drawn pane reads: `label` is the figure (drawn by
// the usage-motion Client), `rest` the text beside it.
async function header(ui: any) {
  const box = findKey(await ui.drawn(), 'usage-header')
  const label = box && findKey(box, 'usage-motion') ? textOf(await ui.drawn({ in: 'usage-motion' })) : ''

  return { label, rest: box ? textOf(box) : '' }
}

test('U-01 The countdown shows beside the 5-hour figure', async ($: any, on: any) => {
  world($, on)
  await start($)

  for (const surface of ['terminal', 'desktop']) {
    const ui = await drawPane($, surface, paneProps(40))
    const drawn = await header(ui)
    await ui.unmount()

    expect(`(${surface}) figure: ${drawn.label}`).toBe(`(${surface}) figure: 5h 42%`)
    expect(`(${surface}) beside it: ${drawn.rest}`).toBe(`(${surface}) beside it:  · 5h reset 1h 24m`)
  }
})

test('U-03 The countdown refreshes at the displayed minute boundary', async ($: any, on: any) => {
  const { h, clock } = world($, on)
  await start($)
  const ui = await drawPane($, 'terminal', paneProps(40))
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 24m')

  const before = renders(h)
  await clock.advance(29999)
  expect(`pane invalidations 1 ms before the boundary: ${renders(h) - before}`).toBe('pane invalidations 1 ms before the boundary: 0')

  await clock.advance(1)
  expect(`pane invalidated at the boundary: ${renders(h) > before}`).toBe('pane invalidated at the boundary: true')

  await ui.redraw()
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 23m')
})

test('U-04 A reset-only update at the same percentage redraws once', async ($: any, on: any) => {
  const { h } = world($, on)
  await start($)
  const ui = await drawPane($, 'terminal', paneProps(40))
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 24m')

  const before = renders(h)
  await measure($, [five(42, R_LATER)])
  expect(`pane invalidations after the measurement: ${renders(h) - before}`).toBe('pane invalidations after the measurement: 1')

  await ui.redraw()
  const drawn = await header(ui)
  expect(drawn.label).toBe('5h 42%')
  expect(drawn.rest).toBe(' · 5h reset 1h 54m')
})

test('U-06 Rollover shows the new window\'s countdown', async ($: any, on: any) => {
  // Ten seconds past R, with five_hour at 90% still resetting R.
  const { h } = world($, on, Date.parse('2026-12-14T15:00:10.000Z'), [five(90)])
  await start($)
  const ui = await drawPane($, 'terminal', paneProps(40))
  const expired = await header(ui)
  expect(expired.label).toBe('5h 90%')
  expect(expired.rest).not.toContain('5h reset')

  const before = renders(h)
  await measure($, [five(3, '2026-12-14T20:00:00.000Z')])
  expect(`pane invalidated by the rollover: ${renders(h) > before}`).toBe('pane invalidated by the rollover: true')

  await ui.redraw()
  const rolled = await header(ui)
  expect(rolled.label).toBe('5h 3%')
  expect(rolled.rest).toBe(' · 5h reset 5h 0m')
})

test('U-07 The countdown hides at expiry and stops waking', async ($: any, on: any) => {
  const { h, clock } = world($, on, Date.parse('2026-12-14T14:59:30.000Z'))
  await start($)
  const ui = await drawPane($, 'terminal', paneProps(40))
  expect((await header(ui)).rest).toBe(' · 5h reset 1m')

  const before = renders(h)
  await clock.advance(30000)
  expect(`pane invalidated at expiry: ${renders(h) > before}`).toBe('pane invalidated at expiry: true')

  await ui.redraw()
  const expired = await header(ui)
  expect(expired.label).toBe('5h 42%')
  expect(expired.rest).not.toContain('5h reset')

  const settled = renders(h)
  await clock.advance(120000)
  expect(`pane invalidations after expiry: ${renders(h) - settled}`).toBe('pane invalidations after expiry: 0')
})

test('U-10 The countdown appears when its text shrinks to fit', async ($: any, on: any) => {
  // 13:59:30 is 61 minutes before R: "5h reset 1h 1m" needs 30 columns on
  // terminal, and the pane is 29 wide. The shortest text, "5h reset 59m", needs 28.
  const { h, clock } = world($, on, Date.parse('2026-12-14T13:59:30.000Z'))
  await start($)
  const ui = await drawPane($, 'terminal', paneProps(29))
  expect((await header(ui)).rest).not.toContain('5h reset')

  // 14:00:00: "5h reset 1h 0m", still 30 columns. The wake must have come even
  // though the text was hidden: the pane is only redrawn when it is invalidated.
  let before = renders(h)
  await clock.advance(30000)
  expect(`pane invalidated at 14:00:00: ${renders(h) > before}`).toBe('pane invalidated at 14:00:00: true')
  await ui.redraw()
  expect((await header(ui)).rest).not.toContain('5h reset')

  // 14:01:00: "5h reset 59m" fits.
  before = renders(h)
  await clock.advance(60000)
  expect(`pane invalidated at 14:01:00: ${renders(h) > before}`).toBe('pane invalidated at 14:01:00: true')
  await ui.redraw()
  expect((await header(ui)).rest).toContain(' · 5h reset 59m')
})

test('U-11 Close and reopen', async ($: any, on: any) => {
  const { h, clock } = world($, on)
  await start($)
  await h.run()
  expect(h.opens).toHaveLength(1)
  const first = await drawPane($, 'terminal', paneProps(40))
  expect((await header(first)).rest).toBe(' · 5h reset 1h 24m')

  // The person runs the command again: the pane is open, so the mod closes it.
  await h.run()
  expect(h.closes).toHaveLength(1)
  await first.unmount()

  const closed = renders(h)
  await clock.advance(60000)
  expect(`pane invalidations while closed: ${renders(h) - closed}`).toBe('pane invalidations while closed: 0')

  await clock.advance(60000)
  await h.run()
  expect(h.opens).toHaveLength(2)
  const second = await drawPane($, 'terminal', paneProps(40))
  expect((await header(second)).rest).toBe(' · 5h reset 1h 22m')

  const reopened = renders(h)
  await clock.advance(30000)
  expect(`pane invalidated by the reopened pane: ${renders(h) > reopened}`).toBe('pane invalidated by the reopened pane: true')
})

// The panes the engine lists, by id (what the harness's `ui.panes` stub answers).
const listed = (h: any) => h.panes.map((pane: any) => pane.id).join(',')

test('U-24 A refused close keeps the countdown running', async ($: any, on: any) => {
  // A hook beneath the mod answers ui.close without passing it on: the pane stays.
  const { h, clock } = world($, on, T0, [five(42)], () => ({ value: undefined }))
  await start($)
  await h.run()
  expect(h.opens).toHaveLength(1)
  const ui = await drawPane($, 'terminal', paneProps(40))
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 24m')

  // The person runs the command again: the pane is open, so the mod asks to close it.
  await h.run()
  expect(`closes that reached the engine: ${h.closes.length}`).toBe('closes that reached the engine: 0')
  expect(`panes listed after the refused close: ${listed(h)}`).toBe('panes listed after the refused close: flow')

  const before = renders(h)
  await clock.advance(30000)
  expect(`pane invalidated 30000 ms after the refused close: ${renders(h) > before}`).toBe('pane invalidated 30000 ms after the refused close: true')

  await ui.redraw()
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 23m')

  const again = renders(h)
  await clock.advance(60000)
  expect(`pane invalidated again 60000 ms later: ${renders(h) > again}`).toBe('pane invalidated again 60000 ms later: true')
})

test('U-25 A throwing inner close hook still cancels the timer', async ($: any, on: any) => {
  // A hook beneath the mod passes ui.close on (the engine closes the pane) and then throws.
  const { h, clock } = world($, on, T0, [five(42)], async (_e, stub) => {
    await stub()

    throw new Error('the inner close hook failed')
  })
  await start($)
  await h.run()
  const ui = await drawPane($, 'terminal', paneProps(40))
  expect((await header(ui)).rest).toBe(' · 5h reset 1h 24m')

  // The command's failure, if any, is caught: the contract does not say whether it rejects.
  await h.run().then(() => undefined, () => undefined)
  expect(`closes that reached the engine: ${h.closes.length}`).toBe('closes that reached the engine: 1')
  expect(`panes listed after the close: [${listed(h)}]`).toBe('panes listed after the close: []')
  await ui.unmount()

  const closed = renders(h)
  await clock.advance(60000)
  expect(`pane invalidations from the countdown after the close: ${renders(h) - closed}`).toBe('pane invalidations from the countdown after the close: 0')
})

test('U-26 (pane) A close that finishes after a reopen leaves the new pane\'s wake', async ($: any, on: any) => {
  // A hook beneath the mod holds ui.close until the test lets it go.
  let release: () => void = () => {}
  let reached: () => void = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const arrived = new Promise<void>(resolve => { reached = resolve })
  const { h, clock } = world($, on, T0, [five(42)], async (_e, stub) => {
    reached()
    await held

    return stub()
  })
  await start($)
  await h.run()
  const first = await drawPane($, 'terminal', paneProps(40))
  expect((await header(first)).rest).toBe(' · 5h reset 1h 24m')

  // A close begins and waits in the hook beneath the mod.
  const closing = h.run()
  await arrived

  // The person closes the pane (the engine no longer lists it) and runs the command
  // again while that close is in flight: the mod opens the pane, and it is drawn:
  // it arms its wake.
  h.personCloses()
  await h.run()
  expect(`opens that reached the engine: ${h.opens.length}`).toBe('opens that reached the engine: 2')
  await first.unmount()
  const second = await drawPane($, 'terminal', paneProps(40))
  expect((await header(second)).rest).toBe(' · 5h reset 1h 24m')

  // The first close finishes.
  release()
  await closing
  expect(`closes that reached the engine: ${h.closes.length}`).toBe('closes that reached the engine: 1')

  const before = renders(h)
  await clock.advance(30000)
  expect(`pane invalidated by the reopened pane's wake: ${renders(h) > before}`).toBe('pane invalidated by the reopened pane\'s wake: true')
})

// ---- Unit layer ----

// The ports `createUsage` takes, as recording doubles. `at` is what `now` answers
// (a test moves it); `afters` and `everys` hold every timer handed out, with
// `cancelled` set by its `cancel`; `afterCalls` counts the calls of `after`, the
// ones that threw included; `nowCalls` and `invalidations` are counts.
function ports(limits: any[] = [five(42)]) {
  const p: any = {
    at: T0,
    limits,
    nowCalls: 0,
    invalidations: 0,
    afterCalls: 0,
    afterThrows: false,
    afters: [] as any[],
    everys: [] as any[],
  }
  const timer = (list: any[], ms: number, fn: () => void) => {
    const t: any = { ms, fn, cancelled: false, cancel: () => { t.cancelled = true } }
    list.push(t)

    return t
  }

  p.now = async () => {
    p.nowCalls += 1

    return p.at
  }
  p.after = (ms: number, fn: () => void) => {
    p.afterCalls += 1
    if (p.afterThrows) throw new Error('the timer port refused')

    return timer(p.afters, ms, fn)
  }
  p.every = (ms: number, fn: () => void) => timer(p.everys, ms, fn)
  p.invalidate = () => { p.invalidations += 1 }
  p.usage = async () => ({ rateLimits: p.limits })
  p.resolve = () => ({ Box: 'Box', Text: 'Text', Image: 'Image', Client: 'Client' })

  return p
}

// The input of a draw on `surface` at `columns` body columns.
const input = (surface: string = 'terminal', columns = 40) => ({ surface, props: { bodyColumns: columns } })

// The draw argument `render` takes after the fix: the generation taken when the
// draw began and the draw's one clock read, answering `now`.
function drawOf(usage: any, now: number | undefined = T0) {
  const generation = typeof usage.generation === 'function' ? usage.generation() : 0

  return { generation, now: async () => now }
}

// Impact frames are running: five_hour went from 40% to 42% while the "terminal"
// surface allowed animation. Returns the frame timer.
async function shipInMotion(usage: any, p: any) {
  await usage.measure(p, { rateLimits: [five(40)] })
  await usage.message(p, { requestId: PANE, surface: 'terminal', data: { mayAnimate: true } })
  await usage.measure(p, { rateLimits: [five(42)] })
  expect(p.everys).toHaveLength(1)

  return p.everys[0]
}

test('U-05 A reset-only update during ship motion keeps the motion', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  const frames = await shipInMotion(usage, p)
  expect(frames.cancelled).toBe(false)

  p.at = T0 + 300
  await usage.measure(p, { rateLimits: [five(42, R_LATER)] })
  expect(`impact frame timer cancelled: ${frames.cancelled}`).toBe('impact frame timer cancelled: false')
  expect(`frame timers started: ${p.everys.length}`).toBe('frame timers started: 1')

  const drawn = await usage.render(p, input(), drawOf(usage, T0 + 300))
  expect(textOf(drawn)).toBe(' · 5h reset 1h 54m')
})

test('U-12 A close during an in-flight draw arms no wake', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  await usage.seed(p)

  // The draw began before the close: it holds the generation of that moment.
  const generation = usage.generation()
  usage.close()

  await usage.render(p, input(), { generation, now: async () => T0 })
  expect(`ports.after calls: ${p.afterCalls}`).toBe('ports.after calls: 0')
})

test('U-13 A stale draw leaves the reopened pane\'s wake alone', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  await usage.seed(p)

  const stale = usage.generation()
  usage.close()
  const current = usage.generation()
  expect(current).not.toBe(stale)

  // The draw of the reopened pane arms one wake.
  await usage.render(p, input(), { generation: current, now: async () => T0 })
  expect(p.afters).toHaveLength(1)
  const wake = p.afters[0]

  // The stale draw finishes with a refused clock reading: an early exit, which
  // must not cancel a wake that is not its own.
  await usage.render(p, input(), { generation: stale, now: async () => undefined })
  expect(`wake cancelled: ${wake.cancelled}`).toBe('wake cancelled: false')
  expect(`ports.after calls in total: ${p.afterCalls}`).toBe('ports.after calls in total: 1')
})

test('U-14 Closing stops the ship\'s frame loop', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  const frames = await shipInMotion(usage, p)
  expect(frames.cancelled).toBe(false)

  usage.close()
  expect(`frame timer cancelled: ${frames.cancelled}`).toBe('frame timer cancelled: true')
})

test('U-19 A throwing timer port cannot break the draw', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  await usage.seed(p)
  p.afterThrows = true

  const outcome = await usage.render(p, input(), drawOf(usage)).then(
    (value: any) => ({ resolved: true, value }),
    (error: any) => ({ resolved: false, error: String(error) }),
  )
  expect(`the draw: ${outcome.resolved ? 'resolved' : `rejected with ${outcome.error}`}`).toBe('the draw: resolved')
  expect(findKey(outcome.value, 'usage-header')).toBeDefined()

  // No wake was recorded: the next draw in the same minute asks for one again.
  await usage.render(p, input(), drawOf(usage))
  expect(`ports.after calls: ${p.afterCalls}`).toBe('ports.after calls: 2')
})

test('U-20 One clock read per draw', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  await usage.seed(p)
  p.nowCalls = 0

  let drawReads = 0
  const generation = typeof usage.generation === 'function' ? usage.generation() : 0
  await usage.render(p, input(), {
    generation,
    now: async () => {
      drawReads += 1

      return T0
    },
  })
  expect(`the draw's now() calls: ${drawReads}`).toBe('the draw\'s now() calls: 1')
  expect(`ports.now calls: ${p.nowCalls}`).toBe('ports.now calls: 0')
})

test('U-26 A close that finishes after a reopen leaves the new pane\'s wake', async () => {
  const usage: any = createUsage(true, PANE)
  const p = ports()
  await usage.seed(p)

  // A close begins and captures generation G.
  const closing = usage.generation()

  // The pane is opened again; its draw, with the new generation, arms wake W.
  usage.open()
  const reopened = usage.generation()
  expect(`generation changed by the reopen: ${reopened !== closing}`).toBe('generation changed by the reopen: true')
  await usage.render(p, input(), { generation: reopened, now: async () => T0 })
  expect(p.afters).toHaveLength(1)
  const wake = p.afters[0]

  // The first close finishes, with its own generation.
  usage.close(closing)
  expect(`wake cancelled: ${wake.cancelled}`).toBe('wake cancelled: false')
  expect(`generation after the stale close: ${usage.generation() === reopened}`).toBe('generation after the stale close: true')
})
