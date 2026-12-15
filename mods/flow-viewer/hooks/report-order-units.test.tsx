// Unit tests for flow-viewer B-237 (task flow-viewer-h3-m3-order): a lead's report
// that arrives before its spawn is kept and applied, and an older graph cannot sync
// over a newer one. The units covered:
//   - the buffer: recordAgentReport on an unknown agent id appends to
//     graph.earlyReports;
//   - the apply step: recordAgentSpawn for the same id removes the entry and the
//     report's effect shows on the role;
//   - the eviction bound: 16 entries, oldest evicted;
//   - syncNodeAttempt's guard: a node whose graphRev is greater than graph.rev is
//     returned unchanged;
//   - ensureGraph repairs a value without earlyReports/rev into [] and 0;
//   - cloneGraph keeps earlyReports and rev as copies;
//   - restampLeadReport exists in pipeline.ts.
//
// The exact shape of an earlyReports entry is not specified, so entries are checked
// by length and by whether their JSON carries the agent id / status / text.
//
// cloneGraph, restampLeadReport (hooks/pipeline.ts) and syncNodeAttempt
// (hooks/register.tsx) are named static imports of what the design creates; until
// they exist the file fails at link time naming them. A dynamic import() is not an
// alternative: the runner refuses it.
//
// Every row is its own test, named `B-237 ...` or `B-237 unit <n>: ...`.
import { expect, test } from 'claude-code/testing'
import { cloneGraph, emptyGraph, ensureGraph, recordAgentReport, recordAgentSpawn, restampLeadReport } from './pipeline'
import { syncNodeAttempt } from './register'

const asJson = (value: unknown): string => JSON.stringify(value)

// A report from an agent the graph has never seen: no spawn came first.
function earlyReport(graph: any, agentId: string, text = 'STATUS: DESIGN', status: any = 'completed'): any {
  return recordAgentReport(graph, { agentId, subagentType: 'architect', status, text }).graph
}

// A graph with a coding-lead and one coder attempt, built from real spawns.
function graphWithAttempt(): any {
  let graph: any = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  graph = recordAgentSpawn(graph, { agentId: 'c-1', parentAgentId: 'cl-1', subagentType: 'coder', description: 'S1: work' }).graph
  return graph
}

function node(overrides: any = {}): any {
  return { id: 'c-1', type: 'coder', label: 'coder', status: 'running', ...overrides }
}

// B-237 (units): an older graph cannot sync over a newer one.
test('B-237: syncNodeAttempt with node graphRev 5 and graph rev 4 returns the node unchanged', () => {
  const graph = graphWithAttempt()
  expect(graph.attempts['c-1']).toBeDefined()
  graph.rev = 4
  const input = node({ graphRev: 5 })
  const out = syncNodeAttempt(input, graph)
  expect(out).toBe(input)
  expect(out.attemptNumber).toBe(undefined)
})

test('B-237: ensureGraph repairs a value without earlyReports or rev into [] and 0, and the maps into {}', () => {
  const repaired: any = ensureGraph({} as any)
  expect(repaired.earlyReports).toEqual([])
  expect(repaired.rev).toBe(0)
  expect(repaired.plans).toEqual({})
  expect(repaired.roles).toEqual({})
  expect(repaired.slices).toEqual({})
  expect(repaired.attempts).toEqual({})
})

// B-237 unit 1: the buffer.
test('B-237 unit 1: a report from an unknown agent id is appended to earlyReports with id, status and text', () => {
  const graph = earlyReport(emptyGraph(), 'early-agent-01', 'STATUS: DESIGN', 'completed')
  expect(graph.earlyReports.length).toBe(1)
  const entry = asJson(graph.earlyReports[0])
  expect(entry).toContain('early-agent-01')
  expect(entry).toContain('completed')
  expect(entry).toContain('STATUS: DESIGN')
})

// B-237 unit 2: the apply step.
test('B-237 unit 2: a spawn for the same agent id removes the early report and applies its effect', () => {
  const buffered = earlyReport(emptyGraph(), 'early-agent-01', 'STATUS: DESIGN', 'completed')
  expect(buffered.earlyReports.length).toBe(1)
  const spawned: any = recordAgentSpawn(buffered, {
    agentId: 'early-agent-01',
    subagentType: 'architect',
    description: 'design',
  }).graph
  expect(spawned.earlyReports.length).toBe(0)
  const role = spawned.roles['main|architect']
  expect(role.agentIds).toContain('early-agent-01')
  expect(role.status).toBe('completed')
  expect(role.statusText).toBe('STATUS: DESIGN')
})

// B-237 unit 3: the eviction bound.
test('B-237 unit 3: 17 early reports from 17 distinct agents leave 16 entries and evict the oldest', () => {
  let graph: any = emptyGraph()
  for (let i = 1; i <= 17; i++) {
    graph = earlyReport(graph, `early-agent-${String(i).padStart(2, '0')}`)
  }
  expect(graph.earlyReports.length).toBe(16)
  const all = asJson(graph.earlyReports)
  expect(all).not.toContain('early-agent-01')
  expect(all).toContain('early-agent-02')
  expect(all).toContain('early-agent-17')
})

// B-237 unit 4: syncNodeAttempt's guard.
test('B-237 unit 4: node graphRev 5 against graph rev 4 returns the identical node', () => {
  const graph = graphWithAttempt()
  graph.rev = 4
  const input = node({ graphRev: 5 })
  const out = syncNodeAttempt(input, graph)
  expect(out).toBe(input)
  expect(out).toEqual(node({ graphRev: 5 }))
})

test('B-237 unit 4 counter-row: node graphRev 4 against graph rev 5 with an attempt present is synced', () => {
  const graph = graphWithAttempt()
  graph.rev = 5
  const input = node({ graphRev: 4 })
  const out = syncNodeAttempt(input, graph)
  expect(out).not.toBe(input)
  expect(out.attemptNumber).toBe(graph.attempts['c-1'].number)
  expect(out.sliceId).toBe('S1')
})

test('B-237 unit 4 counter-row: node without graphRev against graph rev 5 with an attempt present is synced', () => {
  const graph = graphWithAttempt()
  graph.rev = 5
  const input = node()
  const out = syncNodeAttempt(input, graph)
  expect(out).not.toBe(input)
  expect(out.attemptNumber).toBe(graph.attempts['c-1'].number)
  expect(out.sliceId).toBe('S1')
})

// B-237 unit 5: cloneGraph keeps earlyReports and rev, as copies.
test('B-237 unit 5: cloneGraph keeps earlyReports and rev without sharing the array', () => {
  const source = earlyReport(emptyGraph(), 'early-agent-01')
  source.rev = 3
  const copy: any = cloneGraph(source)
  expect(copy.rev).toBe(3)
  expect(copy.earlyReports.length).toBe(1)
  expect(asJson(copy.earlyReports)).toContain('early-agent-01')
  expect(copy.earlyReports).not.toBe(source.earlyReports)
  copy.earlyReports.push({ agentId: 'extra' })
  expect(source.earlyReports.length).toBe(1)
})

// B-237 unit 6: restampLeadReport is a function of pipeline.ts.
test('B-237 unit 6: restampLeadReport is a function exported from pipeline.ts', () => {
  expect(typeof restampLeadReport).toBe('function')
})
