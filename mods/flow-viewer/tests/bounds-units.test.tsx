// Unit tests for flow-viewer M2: bounding session state growth. pruneGraph
// (hooks/pipeline.ts) drops finished work from the session graph so it does not grow
// without limit, and keeps everything a card could still show.
//
// Limits (pipeline.ts): FINISHED_PLAN_KEEP 4, FINISHED_MAIN_ROLE_KEEP 4,
// ROLE_AGENT_ID_KEEP 16, SETTLED_TASK_KEEP 16.
//
// B-247  the newest four hidden plans and every shown plan are kept; no change returns
//        the same reference; the input is never mutated; retry history survives.
// B-248  hidden no-slug main roles are bounded to four; a role's agent ids to sixteen
//        (a marked id is kept).
// B-249  settled pending tasks are bounded to sixteen; live (unassigned lead) tasks stay.
//
// Graphs are built only through the real record functions (emptyGraph,
// recordTaskCreate, recordAgentSpawn, recordAgentReport). Each test asserts its fixture
// first (plan order, role status, planShown), so a red caused by a broken fixture is
// told apart from a red caused by pruneGraph itself. `pruneGraph` is a named static
// import of what the design creates; until it exists the file fails at link time
// naming it.
//
// Every row is its own test, named `B-nnn row N: ...`. A later slice appends the
// B-250 rows to this file as a further block of tests.
import { expect, test } from 'claude-code/testing'
import {
  emptyGraph,
  planShown,
  pruneGraph,
  recordAgentReport,
  recordAgentSpawn,
  recordTaskCreate,
} from '../hooks/pipeline'
import { boundDropped } from '../hooks/expiry'

const NONE: ReadonlySet<string> = new Set<string>()
const planKey = (i: number): string => `/r|p${i}`
const planKeys = (...ids: number[]): string[] => ids.map(planKey)

function spawn(graph: any, input: any): any {
  return recordAgentSpawn(graph, input).graph
}

function report(graph: any, input: any): any {
  return recordAgentReport(graph, input).graph
}

// Plan i: a TaskCreate for coding-lead cl-i, the lead spawned (named), coder c-i under
// it on slice S1, c-i reports completed, cl-i reports completed with `leadText`.
// With a Summary report the plan is finished and hidden; `reportCoder: false` leaves
// c-i running; `reportLead: false` leaves cl-i running.
function addPlan(
  graph: any,
  i: number,
  opts: { leadText?: string; reportCoder?: boolean; reportLead?: boolean } = {},
): any {
  const { leadText = 'Summary', reportCoder = true, reportLead = true } = opts
  let g = recordTaskCreate(graph, `impl: /r | p${i} | coding-lead "cl-${i}"`)
  g = spawn(g, { agentId: `cl-${i}`, subagentType: 'coding-lead', name: `cl-${i}`, description: 'implement' })
  g = spawn(g, { agentId: `c-${i}`, parentAgentId: `cl-${i}`, subagentType: 'coder', description: 'S1: work' })
  if (reportCoder) {
    g = report(g, { agentId: `c-${i}`, parentAgentId: `cl-${i}`, subagentType: 'coder', status: 'completed', text: 'ok' })
  }
  if (reportLead) {
    g = report(g, { agentId: `cl-${i}`, subagentType: 'coding-lead', status: 'completed', text: leadText })
  }
  return g
}

function plans(from: number, to: number, opts: Parameters<typeof addPlan>[2] = {}): any {
  let g: any = emptyGraph()
  for (let i = from; i <= to; i++) g = addPlan(g, i, opts)
  return g
}

// Fixture precondition: plan i is a finished plan that no card would show.
function expectHidden(graph: any, i: number, marked: ReadonlySet<string> = NONE): void {
  const plan = graph.plans[planKey(i)]
  expect(plan).toBeDefined()
  expect(plan.roleKeys).toEqual([`${planKey(i)}|coding-lead`])
  expect(planShown(plan, graph, marked)).toBe(false)
}

// B-247 row 1: six finished plans, the newest four stay.
test('B-247 row 1: six hidden plans leave p3 to p6, and nothing of p1 and p2', () => {
  const graph = plans(1, 6)
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6))
  for (let i = 1; i <= 6; i++) expectHidden(graph, i)
  expect(graph.attempts['c-1']).toBeDefined()
  expect(graph.attempts['c-2']).toBeDefined()

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.planOrder).toEqual(planKeys(3, 4, 5, 6))
  expect(Object.keys(pruned.plans).sort()).toEqual(planKeys(3, 4, 5, 6))
  expect(pruned.roleOrder).toEqual(planKeys(3, 4, 5, 6).map(k => `${k}|coding-lead`))
  expect(Object.keys(pruned.roles).sort()).toEqual([...pruned.roleOrder].sort())
  expect(pruned.sliceOrder).toEqual(planKeys(3, 4, 5, 6).map(k => `${k}|coding-lead|S1`))
  expect(Object.keys(pruned.slices).sort()).toEqual([...pruned.sliceOrder].sort())
  expect(pruned.attempts['c-1']).toBeUndefined()
  expect(pruned.attempts['c-2']).toBeUndefined()
  for (let i = 3; i <= 6; i++) expect(pruned.attempts[`c-${i}`]).toBeDefined()
  expect(pruned.pendingTasks.map((t: any) => t.planKey)).toEqual(planKeys(3, 4, 5, 6))
})

// B-247 row 2: a blocked slice keeps plan p1 shown; p2 is the one that goes.
test('B-247 row 2: p1 with a BLOCKED slice stays, and p2 is evicted', () => {
  let graph: any = addPlan(emptyGraph(), 1, { leadText: 'Summary\nBLOCKED: S1' })
  for (let i = 2; i <= 6; i++) graph = addPlan(graph, i)
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6))
  expect(graph.slices[`${planKey(1)}|coding-lead|S1`].blocked).toBe(true)
  expect(planShown(graph.plans[planKey(1)], graph, NONE)).toBe(true)
  for (let i = 2; i <= 6; i++) expectHidden(graph, i)

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.planOrder).toEqual(planKeys(1, 3, 4, 5, 6))
  expect(pruned.plans[planKey(2)]).toBeUndefined()
  expect(pruned.attempts['c-2']).toBeUndefined()
  expect(pruned.attempts['c-1']).toBeDefined()
})

// B-247 row 3: a running coder keeps plan p1 shown.
test('B-247 row 3: p1 whose coder never reported stays, and p2 is evicted', () => {
  let graph: any = addPlan(emptyGraph(), 1, { reportCoder: false })
  for (let i = 2; i <= 6; i++) graph = addPlan(graph, i)
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6))
  expect(graph.attempts['c-1'].status).toBe('running')
  expect(planShown(graph.plans[planKey(1)], graph, NONE)).toBe(true)
  for (let i = 2; i <= 6; i++) expectHidden(graph, i)

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.planOrder).toContain(planKey(1))
  expect(pruned.planOrder).not.toContain(planKey(2))
  expect(pruned.planOrder).toEqual(planKeys(1, 3, 4, 5, 6))
  expect(pruned.attempts['c-1']).toBeDefined()
})

// B-247 row 4: a marked loop keeps plan p1 shown.
test('B-247 row 4: p1 with its lead marked stays, and p2 is evicted', () => {
  const graph = plans(1, 6)
  const marked: ReadonlySet<string> = new Set(['cl-1'])
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6))
  expectHidden(graph, 1)
  expect(planShown(graph.plans[planKey(1)], graph, marked)).toBe(true)
  for (let i = 2; i <= 6; i++) expectHidden(graph, i, marked)

  const pruned: any = pruneGraph(graph, marked)

  expect(pruned.planOrder).toContain(planKey(1))
  expect(pruned.planOrder).not.toContain(planKey(2))
  expect(pruned.planOrder).toEqual(planKeys(1, 3, 4, 5, 6))
  expect(pruned.attempts['c-1']).toBeDefined()
})

// B-247 row 5: a live pending task (an unassigned lead task) keeps its plan.
test('B-247 row 5: p1 with a second, not yet spawned test-lead task stays', () => {
  let graph: any = plans(1, 6)
  graph = recordTaskCreate(graph, 'impl: /r | p1 | test-lead "tl-1"')
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6))
  const live = graph.pendingTasks.find((t: any) => t.name === 'tl-1')
  expect(live).toBeDefined()
  expect(live.planKey).toBe(planKey(1))
  expect(live.assignedAgentId).toBeUndefined()
  for (let i = 1; i <= 6; i++) expectHidden(graph, i)

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.planOrder).toContain(planKey(1))
  expect(pruned.plans[planKey(1)]).toBeDefined()
  expect(pruned.attempts['c-1']).toBeDefined()
  expect(pruned.pendingTasks.some((t: any) => t.name === 'tl-1')).toBe(true)
  // p1 is not a candidate, so five candidates remain, and the oldest of them goes.
  expect(pruned.planOrder).toEqual(planKeys(1, 3, 4, 5, 6))
})

// B-247 row 6: nothing qualifies, so the very same graph comes back.
test('B-247 row 6: four hidden plans return the same reference', () => {
  const graph = plans(1, 4)
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4))
  for (let i = 1; i <= 4; i++) expectHidden(graph, i)

  const pruned = pruneGraph(graph, NONE)

  expect(pruned).toBe(graph)
})

// B-247 row 7: the input graph is not mutated; the result is a new graph.
test('B-247 row 7: pruneGraph leaves its input graph equal to its snapshot', () => {
  const graph = plans(1, 6)
  expect(graph.planOrder).toHaveLength(6)
  for (let i = 1; i <= 6; i++) expectHidden(graph, i)
  const snapshot = JSON.stringify(graph)
  const rev = graph.rev

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.planOrder).toHaveLength(4)
  expect(pruned).not.toBe(graph)
  expect(JSON.stringify(graph)).toBe(snapshot)
  expect(graph.planOrder).toHaveLength(6)
  expect(graph.attempts['c-1']).toBeDefined()
  expect(pruned.rev).toBe(rev)
})

// B-247 row 8: retry history of a visible plan is untouched, and numbering continues.
test('B-247 row 8: slice S3 keeps attempts a1, a2, a3 and a later a4 is attempt 4', () => {
  // p1: the lead is running; S3 has a1 failed, a2 failed, a3 running.
  let graph: any = recordTaskCreate(emptyGraph(), 'impl: /r | p1 | coding-lead "cl-1"')
  graph = spawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  for (const id of ['a1', 'a2', 'a3']) {
    graph = spawn(graph, { agentId: id, parentAgentId: 'cl-1', subagentType: 'coder', description: 'S3: x' })
  }
  for (const id of ['a1', 'a2']) {
    graph = report(graph, { agentId: id, parentAgentId: 'cl-1', subagentType: 'coder', status: 'failed', text: 'boom' })
  }
  // Six finished plans after it, so that pruneGraph has work to do elsewhere.
  for (let i = 2; i <= 7; i++) graph = addPlan(graph, i)

  const sliceKey = `${planKey(1)}|coding-lead|S3`
  expect(graph.slices[sliceKey].attemptIds).toEqual(['a1', 'a2', 'a3'])
  expect(graph.attempts['a1'].status).toBe('failed')
  expect(graph.attempts['a2'].status).toBe('failed')
  expect(graph.attempts['a3'].status).toBe('running')
  expect(planShown(graph.plans[planKey(1)], graph, NONE)).toBe(true)
  expect(graph.planOrder).toEqual(planKeys(1, 2, 3, 4, 5, 6, 7))

  const pruned: any = pruneGraph(graph, NONE)

  // Pruning happened (p2 and p3 are the oldest of six hidden plans) and spared p1.
  expect(pruned.planOrder).toEqual(planKeys(1, 4, 5, 6, 7))
  expect(pruned.slices[sliceKey].attemptIds).toEqual(['a1', 'a2', 'a3'])
  expect(pruned.attempts['a1'].number).toBe(1)
  expect(pruned.attempts['a2'].number).toBe(2)
  expect(pruned.attempts['a3'].number).toBe(3)

  const next = recordAgentSpawn(pruned, { agentId: 'a4', parentAgentId: 'cl-1', subagentType: 'coder', description: 'S3: x' })
  const nextGraph: any = next.graph
  expect(next.nodeMeta.attemptNumber).toBe(4)
  expect(nextGraph.slices[sliceKey].attemptIds).toEqual(['a1', 'a2', 'a3', 'a4'])
})

// B-248 row 1: no-slug main coding-leads are bounded to the newest four.
test('B-248 row 1: six hidden no-slug coding-leads leave main|coding-lead#3 to #6', () => {
  let graph: any = emptyGraph()
  for (let i = 1; i <= 6; i++) {
    graph = spawn(graph, { agentId: `cl-${i}`, subagentType: 'coding-lead', name: `cl-${i}`, description: 'implement' })
    graph = spawn(graph, { agentId: `c-${i}`, parentAgentId: `cl-${i}`, subagentType: 'coder', description: 'S1: work' })
    graph = report(graph, { agentId: `c-${i}`, parentAgentId: `cl-${i}`, subagentType: 'coder', status: 'completed', text: 'ok' })
    graph = report(graph, { agentId: `cl-${i}`, subagentType: 'coding-lead', status: 'completed', text: 'Summary' })
  }
  const all = [1, 2, 3, 4, 5, 6].map(i => `main|coding-lead#${i}`)
  expect(graph.roleOrder).toEqual(all)
  expect(graph.planOrder).toEqual([])
  for (const key of all) {
    const role = graph.roles[key]
    expect(role.planKey).toBe('main')
    expect(role.noSlug).toBe(true)
    expect(role.status).toBe('completed')
    expect(graph.sliceOrder).toContain(`${key}|S1`)
  }

  const pruned: any = pruneGraph(graph, NONE)

  const kept = [3, 4, 5, 6].map(i => `main|coding-lead#${i}`)
  expect(pruned.roleOrder).toEqual(kept)
  expect(Object.keys(pruned.roles).sort()).toEqual([...kept].sort())
  expect(pruned.sliceOrder).toEqual(kept.map(k => `${k}|S1`))
  expect(pruned.attempts['c-1']).toBeUndefined()
  expect(pruned.attempts['c-2']).toBeUndefined()
  for (let i = 3; i <= 6; i++) expect(pruned.attempts[`c-${i}`]).toBeDefined()
})

// Twenty architect spawns, each reported with a passing first line. Architects share
// the one role `main|architect`, so it accumulates twenty agent ids.
function architects(count: number): any {
  let graph: any = emptyGraph()
  for (let i = 1; i <= count; i++) {
    graph = spawn(graph, { agentId: `arch-${i}`, subagentType: 'architect', description: 'design' })
    graph = report(graph, { agentId: `arch-${i}`, subagentType: 'architect', status: 'completed', text: 'STATUS: DESIGN' })
  }
  return graph
}

const archIds = (from: number, to: number): string[] => {
  const ids: string[] = []
  for (let i = from; i <= to; i++) ids.push(`arch-${i}`)
  return ids
}

// B-248 row 2: a role keeps its newest sixteen agent ids.
test('B-248 row 2: 20 architect agent ids are cut to arch-5 to arch-20', () => {
  const graph = architects(20)
  expect(graph.roleOrder).toEqual(['main|architect'])
  expect(graph.roles['main|architect'].agentIds).toEqual(archIds(1, 20))
  expect(graph.roles['main|architect'].status).toBe('completed')
  expect(graph.roles['main|architect'].statusText).toBe('STATUS: DESIGN')

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.roles['main|architect'].agentIds).toEqual(archIds(5, 20))
  expect(pruned.roleOrder).toEqual(['main|architect'])
})

// B-248 row 3: a marked id survives the cut, in its original place.
test('B-248 row 3: with arch-2 marked, agentIds are arch-2 and arch-5 to arch-20', () => {
  const graph = architects(20)
  expect(graph.roles['main|architect'].agentIds).toEqual(archIds(1, 20))
  const marked: ReadonlySet<string> = new Set(['arch-2'])

  const pruned: any = pruneGraph(graph, marked)

  expect(pruned.roles['main|architect'].agentIds).toEqual(['arch-2', ...archIds(5, 20)])
})

// B-249 row 1: settled tasks are bounded to sixteen; unassigned lead tasks stay.
test('B-249 row 1: the 2 unassigned lead tasks stay and the settled tasks are the newest 16 of 23', () => {
  let graph: any = emptyGraph()
  // 20 TaskCreate + spawn pairs: every task is assigned.
  for (let i = 1; i <= 20; i++) {
    graph = recordTaskCreate(graph, `impl: /r | t${i} | coding-lead "t-${i}"`)
    graph = spawn(graph, { agentId: `t-${i}`, subagentType: 'coding-lead', name: `t-${i}`, description: 'implement' })
  }
  // 2 lead tasks that no spawn takes.
  graph = recordTaskCreate(graph, 'impl: /r | u1 | coding-lead "u-1"')
  graph = recordTaskCreate(graph, 'impl: /r | u2 | coding-lead "u-2"')
  // 3 tasks of a non-lead type.
  for (let i = 1; i <= 3; i++) graph = recordTaskCreate(graph, `impl: /r | k${i} | coder "k-${i}"`)

  expect(graph.planOrder).toHaveLength(22)
  expect(Object.keys(graph.plans).some(k => k.includes('|k'))).toBe(false)

  const names = (g: any): string[] => g.pendingTasks.map((t: any) => t.name)
  expect(graph.pendingTasks).toHaveLength(25)
  expect(names(graph)).toEqual([
    ...Array.from({ length: 20 }, (_, i) => `t-${i + 1}`),
    'u-1',
    'u-2',
    'k-1',
    'k-2',
    'k-3',
  ])
  const assigned = graph.pendingTasks.filter((t: any) => t.assignedAgentId !== undefined)
  expect(assigned).toHaveLength(20)
  expect(graph.pendingTasks.filter((t: any) => t.name === 'u-1' || t.name === 'u-2').every((t: any) => t.assignedAgentId === undefined)).toBe(true)
  expect(graph.pendingTasks.filter((t: any) => t.subagentType === 'coder').every((t: any) => t.assignedAgentId === undefined)).toBe(true)

  const pruned: any = pruneGraph(graph, NONE)

  expect(pruned.pendingTasks).toHaveLength(18)
  expect(names(pruned)).toEqual([
    ...Array.from({ length: 13 }, (_, i) => `t-${i + 8}`),
    'u-1',
    'u-2',
    'k-1',
    'k-2',
    'k-3',
  ])
  expect(names(pruned)).not.toContain('t-7')
})

// B-250: boundDropped(ids, listed?) in hooks/expiry.ts. With `listed`, keep only ids it
// has; drop repeats, keeping the first occurrence; then keep the newest 256 (DROPPED_ID_LIMIT).
const idsN = (count: number): string[] => Array.from({ length: count }, (_, i) => `ids${i}`)

// B-250 row 1: a repeated id is listed once, at its first place.
test('B-250 row 1: (a, b, a) gives a, b', () => {
  expect(boundDropped(['a', 'b', 'a'])).toEqual(['a', 'b'])
})

// B-250 row 2: 300 distinct ids are cut to the last 256, ids44 to ids299.
test('B-250 row 2: 300 ids give the last 256, ids44 to ids299', () => {
  const input = idsN(300)
  expect(input).toHaveLength(300)

  const out = boundDropped(input)

  expect(out).toHaveLength(256)
  expect(out[0]).toBe('ids44')
  expect(out[255]).toBe('ids299')
  expect(out).toEqual(input.slice(44))
})

// B-250 row 3: with a listed set, only ids it has are kept.
test('B-250 row 3: (a, b, c) listed {b} gives b', () => {
  expect(boundDropped(['a', 'b', 'c'], new Set(['b']))).toEqual(['b'])
})

// B-250 row 4: nothing in, nothing out.
test('B-250 row 4: ([], empty set) gives []', () => {
  expect(boundDropped([], new Set())).toEqual([])
})
