// Tests for H4: the overlay (hooks/pulse.tsx) posts a packet's arrival once, when
// the window is focused, and never again for the same packet.
//
// The finding: the overlay adds a packet id to `notified` before it checks
// `surface.isWindowFocused`, so an arrival seen while the window is away is marked
// and never posted after focus. Only the arrival flash is lost; the message is
// delivered by queueDeliveries.
//
// How an arrival is seen from outside: the overlay's `surface.post({ arrivals })`
// reaches the engine as a `ui.message` event (element `pulse-<id>`, module
// `pulse.tsx`), which the mod's own ui.message hook (register.tsx) handles and
// then passes on with next(e). A stub for `ui.message` beneath the mod records
// each pulse post, so a test reads the posted ids directly.
//
// The world, spawn and drawPane helpers follow hooks/motion.test.tsx (B-92), with
// the shared pieces from hooks/harness.ts. `ui.setWindowFocused` sets what the
// module reads as `surface.isWindowFocused`; `ui.advance` moves the frame clock of
// the overlay's timer; `clock.advance` moves the hook clock.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, elems, findKey, paneProps, start } from './harness'

const T = 1_000_000
const FRAME = 50

const AGENT_FILE_AT = '/repo/.claude/agents'
const agentFile = (name: string, color: string) => `---\nname: ${name}\ncolor: ${color}\n---\nYou are ${name}.\n`

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.spawnAnswer = { model: 'test-model' } as any
  h.files = { [`${AGENT_FILE_AT}/architect.md`]: agentFile('architect', 'blue') } as Record<string, string>

  // How many times the mod asked for a redraw: each post it handles asks at once
  // and again when the flash ends. The call goes on to the engine.
  h.invalidations = 0
  on('ui.invalidate', (_: any, e: any, next: any) => {
    h.invalidations += 1

    return next(e)
  })
  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: [] }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', (_: any, e: any) => {
    const suffix = Object.keys(h.files).find(key => e.path.endsWith(key))

    return suffix === undefined ? { deny: 'ENOENT' } : { value: h.files[suffix] }
  })
  return h
}

async function world($: any, on: any, now = T) {
  const h = harness($, on)
  const clock = mock.clock(on, { now })
  await start($)

  return { h, clock }
}

function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({
    prompt: 'go',
    description: 'work',
    subagentType: 'architect',
    ...over,
  })
}

async function frames($: any, ui: any, count: number) {
  for (let i = 0; i < count; i += 1) await ui.advance(FRAME)
}

const PROVIDER = { plugin: 'engine', tier: 'core' }
const BLUE = 'blue_FOR_SUBAGENTS_ONLY'

function report($: any, agentId: string, text: string) {
  return $.agent.report({ agentId, subagentType: 'architect', provider: PROVIDER, status: 'completed', text })
}

// Every colour set anywhere under a drawn node.
function colorsUnder(node: any, out: string[] = []): string[] {
  if (node === null || typeof node !== 'object') return out
  for (const key of ['color', 'borderColor']) {
    if (typeof node.props?.[key] === 'string') out.push(node.props[key])
  }
  for (const kid of elems(node)) colorsUnder(kid, out)

  return out
}

// The mod answers a pulse post (ui.message with `arrivals`, register.tsx) by
// delivering the message and flashing the recipient's card for 550 ms of hook
// clock. The report of a top-level agent flies up to the Boss, whose card takes the
// sender's colour (blue) for the flash; its own border is not blue. Delivery by
// the hook clock (queueDeliveries) flashes nothing, so a flash means a post.
const bossFlashing = async (ui: any) => colorsUnder(findKey(await ui.drawn(), 'root-agent')).includes(BLUE)

// a-1 spawned long ago; the pane drawn; the window unfocused when `unfocusBefore`;
// then a-1 reports, so a 150 ms packet flies up to the Boss. The overlay of a-1
// is first drawn at the report, after the window was given up when unfocused.
async function setup($: any, on: any, unfocusBefore: boolean) {
  const { h, clock } = await world($, on, T - 5000)
  await spawn($, h, 'a-1')
  await clock.advance(5000)
  const ui = await drawPane($, 'terminal', paneProps(30))
  if (unfocusBefore) await ui.setWindowFocused(false)
  await report($, 'a-1', 'Done')

  return { h, ui, clock }
}

// Scenario: the arrival is posted once, when the window is focused.
test('H4 focused on mount: the arrival is posted exactly once', async ($, on) => {
  const { h, ui, clock } = await setup($, on, false)
  expect(await bossFlashing(ui)).toBe(false)

  await frames($, ui, 5)
  expect(await bossFlashing(ui)).toBe(true)

  // Nothing posts the packet again, whatever the window does while it is still
  // in the props: a second post would ask the mod for another redraw.
  const asked = h.invalidations
  await frames($, ui, 4)
  await ui.setWindowFocused(false)
  await ui.setWindowFocused(true)
  await frames($, ui, 4)
  expect(h.invalidations).toBe(asked)

  // The flash ends 550 ms of hook clock after the post, once.
  await clock.advance(600)
  expect(await bossFlashing(ui)).toBe(false)
  await ui.unmount()
})

// Scenario: an arrival that happens while the window is away is posted once, on
// focus. The overlay's first frame is drawn with the window away; the packet
// arrives while the frame clock runs on; nothing is posted until the window is
// focused.
test('H4 unfocused then focused: the arrival is posted exactly once after focus', async ($, on) => {
  const { h, ui, clock } = await setup($, on, true)

  await frames($, ui, 10)
  expect(await bossFlashing(ui)).toBe(false)

  await ui.setWindowFocused(true)
  await frames($, ui, 2)
  expect(await bossFlashing(ui)).toBe(true)

  // Once posted, the arrival is not posted again.
  const asked = h.invalidations
  await frames($, ui, 4)
  await ui.setWindowFocused(false)
  await ui.setWindowFocused(true)
  await frames($, ui, 4)
  expect(h.invalidations).toBe(asked)

  await clock.advance(600)
  expect(await bossFlashing(ui)).toBe(false)
  await ui.unmount()
})
