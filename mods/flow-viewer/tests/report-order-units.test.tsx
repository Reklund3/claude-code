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
import { cloneGraph, emptyGraph, ensureGraph, reconcileGraphWithList, recordAgentReport, recordAgentSpawn, restampLeadReport } from '../hooks/pipeline'
import { syncNodeAttempt } from '../hooks/register'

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

// B-237 unit 6: restampLeadReport, exported from pipeline.ts, moves a held lead report to the current spawn sequence.
test('B-237 unit 6: restampLeadReport exported from pipeline.ts restamps the held report of the same lead and leaves another lead\'s alone', () => {
  const held = { agentId: 'a1', subagentType: 'coding-lead' as const, blocked: true, mainSpawnSeq: 4 }
  const state = { markers: [], requestSeq: 0, mainSpawnSeq: 5, mainDispatched: [], lastLeadReport: held }

  expect(restampLeadReport(state, 'a1', 5).lastLeadReport).toEqual({ ...held, mainSpawnSeq: 5 })
  expect(restampLeadReport(state, 'other', 5)).toEqual(state)
})

// B-256 (units): a specialist's report that arrives before its lead exists is kept.
function coderReport(graph: any, agentId: string, parentAgentId: string, text = 'DONE: S1'): any {
  return recordAgentReport(graph, { agentId, parentAgentId, subagentType: 'coder', status: 'completed', text }).graph
}

test('B-256 row 2: a coder report under an absent coding-lead is buffered with both ids', () => {
  const outcome: any = recordAgentReport(emptyGraph(), {
    agentId: 'c-1',
    parentAgentId: 'cl-1',
    subagentType: 'coder',
    status: 'completed',
    text: 'DONE: S1',
  })
  expect(outcome.buffered).toBe(true)
  expect(outcome.graph.earlyReports.length).toBe(1)
  const entry = asJson(outcome.graph.earlyReports[0])
  expect(entry).toContain('c-1')
  expect(entry).toContain('cl-1')
})

test('B-256 row 3: a buffered orphan coder report survives the coder spawn and no attempt is made', () => {
  const buffered = coderReport(emptyGraph(), 'c-1', 'cl-1')
  const spawned: any = recordAgentSpawn(buffered, {
    agentId: 'c-1',
    parentAgentId: 'cl-1',
    subagentType: 'coder',
    description: 'S1: x',
  }).graph
  expect(spawned.earlyReports.length).toBe(1)
  expect(spawned.attempts['c-1']).toBe(undefined)
})

test('B-256 row 4: once the lead is spawned and the listing shows the coder, the buffered report is applied', () => {
  const buffered = coderReport(emptyGraph(), 'c-1', 'cl-1')
  let graph: any = recordAgentSpawn(buffered, {
    agentId: 'c-1',
    parentAgentId: 'cl-1',
    subagentType: 'coder',
    description: 'S1: x',
  }).graph
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  graph = reconcileGraphWithList(graph, [
    { id: 'cl-1', type: 'coding-lead', status: 'running', kind: 'local_agent', description: 'implement', startTime: 1 },
    { id: 'c-1', type: 'coder', status: 'running', kind: 'local_agent', parentId: 'cl-1', description: 'S1: x', startTime: 2 },
  ] as any)
  expect(graph.attempts['c-1']?.status).toBe('completed')
  expect(graph.earlyReports.length).toBe(0)
})

test('B-256 row 5: 17 orphan coder reports under an absent lead leave 16 entries and evict the oldest', () => {
  let graph: any = emptyGraph()
  for (let i = 1; i <= 17; i++) {
    graph = coderReport(graph, `c-${String(i).padStart(2, '0')}`, 'cl-1')
  }
  expect(graph.earlyReports.length).toBe(16)
  const all = asJson(graph.earlyReports)
  expect(all).not.toContain('c-01')
  expect(all).toContain('c-02')
  expect(all).toContain('c-17')
})

test('B-256 row 6: a docs report under an absent architect is not buffered', () => {
  const outcome: any = recordAgentReport(emptyGraph(), {
    agentId: 'd-1',
    parentAgentId: 'arch-1',
    subagentType: 'docs',
    status: 'completed',
    text: 'done',
  })
  expect(outcome.buffered).toBe(undefined)
  expect(outcome.graph.earlyReports.length).toBe(0)
})

test('B-256 row 7: a coder report under a known test-lead is not buffered', () => {
  let graph: any = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'tl-1', subagentType: 'test-lead', name: 'tl-1', description: 'tests' }).graph
  graph = coderReport(graph, 'c-1', 'tl-1')
  expect(graph.earlyReports.length).toBe(0)
})

test('B-256 row 8: an orphan coder report, then its parent spawned as a test-lead, leaves nothing buffered and no attempt', () => {
  let graph: any = coderReport(emptyGraph(), 'c-1', 'x-1')
  graph = recordAgentSpawn(graph, { agentId: 'x-1', subagentType: 'test-lead', name: 'x-1', description: 'tests' }).graph
  graph = recordAgentSpawn(graph, { agentId: 'c-1', parentAgentId: 'x-1', subagentType: 'coder', description: 'S1: x' }).graph
  expect(graph.earlyReports.length).toBe(0)
  expect(graph.attempts['c-1']).toBe(undefined)
})

// B-257 (units): an early entry is dropped once a resumed or listed agent makes it stale.
const architectListed = (status: string): any[] => [
  { id: 'x-1', type: 'architect', status, kind: 'local_agent', description: 'work', startTime: 1 },
]

test('B-257 row 1: a resume spawn drops the early report of the same agent and the role runs with no status text', () => {
  let graph: any = recordAgentReport(emptyGraph(), { agentId: 'x-1', subagentType: 'architect', status: 'completed', text: 'STATUS: DESIGN' }).graph
  graph = reconcileGraphWithList(graph, architectListed('running') as any)
  graph = recordAgentSpawn(graph, { agentId: 'x-1', subagentType: 'architect', description: 'work', resumeAgentId: 'x-1' }).graph
  expect(graph.earlyReports.filter((e: any) => e.agentId === 'x-1').length).toBe(0)
  expect(graph.roles['main|architect']?.status).toBe('running')
  expect(graph.roles['main|architect']?.statusText).toBe(undefined)
})

test('B-257 row 4: a status set from the listing is not a report, so the resume still runs the role', () => {
  let graph: any = recordAgentSpawn(emptyGraph(), { agentId: 'x-1', subagentType: 'architect', description: 'work' }).graph
  graph = reconcileGraphWithList(graph, architectListed('completed') as any)
  graph = recordAgentReport(graph, { agentId: 'x-1', subagentType: 'architect', status: 'completed', text: 'STATUS: DESIGN' }).graph
  expect(graph.earlyReports.length).toBe(0)
  graph = recordAgentSpawn(graph, { agentId: 'x-1', subagentType: 'architect', description: 'work', resumeAgentId: 'x-1' }).graph
  expect(graph.roles['main|architect']?.status).toBe('running')
})

test('B-257 row 5: two reports from an unspawned architect keep one entry and the role carries the status text', () => {
  let graph: any = emptyGraph()
  graph = recordAgentReport(graph, { agentId: 'x-1', subagentType: 'architect', status: 'completed', text: 'STATUS: DESIGN' }).graph
  graph = recordAgentReport(graph, { agentId: 'x-1', subagentType: 'architect', status: 'completed', text: 'STATUS: DESIGN' }).graph
  expect(graph.roles['main|architect']?.statusText).toBe('STATUS: DESIGN')
  expect(graph.earlyReports.length).toBe(1)
  const entry = asJson(graph.earlyReports[0])
  expect(entry).toContain('x-1')
  expect(entry).toContain('STATUS: DESIGN')
})
