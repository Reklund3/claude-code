// Tests for the arrival-post decision in hooks/pulse.tsx:
//
//   shouldPostArrival(packetId, focused, notified): boolean
//
// It returns true only when the window is focused and the packet id is not yet in
// `notified`; when it returns true it adds the id to `notified`. When unfocused it
// returns false and leaves `notified` alone, so the arrival can still post after
// focus. A packet already notified returns false, focused or not.
//
// Each test builds its own Set, so the order of the tests does not matter.
import { expect, test } from 'claude-code/testing'
import pulse, { shouldPostArrival } from '../hooks/pulse'

test('unfocused arrival of a new packet is not posted and is not marked as notified', () => {
  const notified = new Set<string>()

  expect(shouldPostArrival('p1', false, notified)).toBe(false)
  expect(notified.has('p1')).toBe(false)
})

test('an arrival seen unfocused is posted once the window is focused, and is then marked as notified', () => {
  const notified = new Set<string>()

  expect(shouldPostArrival('p1', false, notified)).toBe(false)
  expect(shouldPostArrival('p1', true, notified)).toBe(true)
  expect(notified.has('p1')).toBe(true)
})

test('a packet already posted is not posted again when focused', () => {
  const notified = new Set<string>()

  expect(shouldPostArrival('p1', false, notified)).toBe(false)
  expect(shouldPostArrival('p1', true, notified)).toBe(true)
  expect(shouldPostArrival('p1', true, notified)).toBe(false)
})

test('focused arrival of a new packet is posted', () => {
  const notified = new Set<string>()

  expect(shouldPostArrival('p2', true, notified)).toBe(true)
})

test('pulse timer stops immediately on the tick if isMotionReduced becomes true', () => {
  let tick: (() => void) | undefined
  let cancels = 0
  let setStateCalls = 0
  let state: any
  const surface: any = {
    elements: { Text: 'Text' },
    get state() { return state },
    setState(next: any) { state = next; setStateCalls += 1 },
    isWindowFocused: true,
    isMotionReduced: false,
    every(_ms: number, fn: () => void) {
      tick = fn
      return () => { cancels += 1 }
    },
    post() {},
  }
  const props = {
    resting: '│ \n└▶',
    arrow: 1,
    transits: [{
      id: 'a-1:down:1000',
      dir: 'down' as const,
      at: 1000,
      ageMs: 0,
      durationMs: 150,
      length: 3,
      color: 'blue',
      owner: true,
      cells: [{ index: 0, row: 0, column: 0 }],
    }],
  }

  pulse(props, surface)
  expect(tick).toBeDefined()
  expect(cancels).toBe(0)
  const beforeTick = setStateCalls

  // Reduced motion turns on before the next timer tick fires: timer cancels and does not setState.
  surface.isMotionReduced = true
  tick!()
  expect(cancels).toBe(1)
  expect(setStateCalls).toBe(beforeTick)
})
