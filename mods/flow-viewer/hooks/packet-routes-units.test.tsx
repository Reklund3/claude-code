// Unit tests for packetRoutes (hooks/packetRoutes.ts): the cells a message's
// packet crosses. The route's own cells are (row 0, column 0) and then (row 1,
// column c) for every c from 0 to ARROW; the expected cells are written from
// LANE and ARROW, not from literal numbers, so a later change of the gutter
// width does not need this file edited.
import { expect, test } from 'claude-code/testing'
import type { AgentNode } from '../types'
import { ARROW, LANE, PAD, nodeTree, packetRoutes } from './packetRoutes'

const AT = 1_000_000

function node(id: string, over: Partial<AgentNode> = {}): AgentNode {
  return { id, type: 'architect', label: 'work', status: 'running', ...over }
}

// The routes of a node list, the way the tree is drawn from it.
function routesOf(nodes: AgentNode[]) {
  const { topLevel, children } = nodeTree(nodes)

  return packetRoutes(topLevel, children)
}

// The own cells of a route in gutter `id`, a message going down.
const ownCells = (id: string) => [
  { gutter: id, row: 0, column: 0 },
  ...Array.from({ length: ARROW + 1 }, (_, column) => ({ gutter: id, row: 1, column })),
]

test('the gutter constants agree: ARROW leaves PAD columns before the card edge', () => {
  expect(ARROW + PAD).toBe(LANE - 1)
})

test('a lone top-level node with a message has the route (row 0, column 0) then (row 1, column 0..ARROW)', () => {
  const routes = routesOf([node('a-1', { message: { dir: 'down', text: 'go', at: AT } })])

  expect(routes).toHaveLength(1)
  expect(routes[0]!.id).toBe(`a-1:down:${AT}`)
  expect(routes[0]!.dir).toBe('down')
  expect(routes[0]!.at).toBe(AT)
  expect(routes[0]!.cells).toEqual(ownCells('a-1'))
  expect(routes[0]!.cells).toHaveLength(ARROW + 2)
})

test('a report from a lone top-level node runs the same cells in reverse', () => {
  const routes = routesOf([node('a-1', { message: { dir: 'up', text: 'Done', at: AT } })])

  expect(routes).toHaveLength(1)
  expect(routes[0]!.id).toBe(`a-1:up:${AT}`)
  expect(routes[0]!.cells).toEqual(ownCells('a-1').reverse())
})

test('a lone top-level node without a message has no route', () => {
  expect(routesOf([node('a-1')])).toEqual([])
})

test('a message without a timestamp has no route', () => {
  expect(routesOf([node('a-1', { message: { dir: 'down', text: 'go' } })])).toEqual([])
})

test('a message with seq appends :seq to the route id without altering at', () => {
  const routes = routesOf([node('a-1', { message: { dir: 'up', text: 'Second', at: AT, seq: 1 } })])

  expect(routes).toHaveLength(1)
  expect(routes[0]!.id).toBe(`a-1:up:${AT}:1`)
  expect(routes[0]!.at).toBe(AT)
  expect(routes[0]!.seq).toBe(1)
})
