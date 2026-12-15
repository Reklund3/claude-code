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
import { shouldPostArrival } from './pulse'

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
