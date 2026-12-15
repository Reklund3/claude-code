// Unit tests for packetRoutes (hooks/packetRoutes.ts): the cells a message's
// packet crosses. The route's own cells are (row 0, column 0) and then (row 1,
// column c) for every c from 0 to ARROW; the expected cells are written from
// LANE and ARROW, not from literal numbers, so a later change of the gutter
// width does not need this file edited. One test draws the pane through
// hooks/harness.ts to check those cells against the gutter the mod draws.
import { expect, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'
import type { AgentNode } from '../types'
import { baseHarness, eachSurface, findKey, start, textOf } from './harness'
import { ARROW, LANE, PAD, createRouteCache, nodeTree, packetRoutes } from '../hooks/packetRoutes'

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

test('the drawn gutter is LANE wide and holds every cell of a route, the arrow in column ARROW', async ($, on) => {
  const h = baseHarness($, on)
  on('ui.status', () => ({ value: undefined }))
  const agent: AgentInfo = {
    id: 'a-1',
    name: 'Architect',
    description: 'Architect',
    type: 'architect',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'Architect',
    startTime: 0,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
  }
  on('agent.list', () => ({ value: [agent] }))
  await start($)
  await h.run()
  const cells = routesOf([node('a-1', { message: { dir: 'down', text: 'go', at: AT } })])[0]!.cells

  await eachSurface($, (tree, surface) => {
    const gutter = findKey(tree, 'gutter-a-1')
    const lines = gutter === undefined ? [] : textOf(gutter).split('\n')
    const at = `(${surface})`

    expect(`${at} gutter lines = ${lines.length}`).toBe(`${at} gutter lines = 5`)
    expect(lines.map(line => line.length)).toEqual(Array(5).fill(LANE))
    for (const cell of cells) {
      expect(`${at} cell row ${cell.row} column ${cell.column} drawn = ${(lines[cell.row] ?? '').length > cell.column}`)
        .toBe(`${at} cell row ${cell.row} column ${cell.column} drawn = true`)
    }
    // Row 0 is the vertical line, row 1 the junction, the dashes and the marker.
    expect(lines[0]![0]).toBe('│')
    expect(lines[1]![0]).toBe('└')
    expect(lines[1]![ARROW]).toBe(ARROW === 0 ? '└' : '─')
    expect(lines[1]!.slice(ARROW + 1)).toBe(' '.repeat(PAD))
  })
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

test('createRouteCache reuses routes across cloned nodes and invalidates when node structure or message stamps change', () => {
  const cache = createRouteCache()
  const call = (nodes: AgentNode[]) => {
    const { topLevel, children } = nodeTree(nodes)
    return cache(nodes, topLevel, children)
  }

  const first = call([node('a-1', { message: { dir: 'down', text: 'go', at: AT } })])
  // Freshly cloned node with identical routing inputs returns the cached array reference.
  const same = call([node('a-1', { message: { dir: 'down', text: 'go', at: AT } })])
  expect(same).toBe(first)

  // Changing seq invalidates the cache and builds a new route array.
  const nextSeq = call([node('a-1', { message: { dir: 'down', text: 'go', at: AT, seq: 1 } })])
  expect(nextSeq).not.toBe(first)
  expect(nextSeq[0]!.id).toBe(`a-1:down:${AT}:1`)

  // Adding a sibling invalidates the cache.
  const withSibling = call([
    node('a-1', { message: { dir: 'down', text: 'go', at: AT, seq: 1 } }),
    node('a-2', { message: { dir: 'up', text: 'done', at: AT } }),
  ])
  expect(withSibling).not.toBe(nextSeq)
  expect(withSibling).toHaveLength(2)
})
