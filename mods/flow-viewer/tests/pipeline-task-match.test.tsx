// Unit tests for flow-viewer finding M4: matching a pending TaskCreate task to a
// spawned lead. In attachLeadToGraph (hooks/pipeline.ts), an unnamed spawn must not
// take a pending task that carries a name; such a task waits for the lead spawned
// with that name. A task created without a name still attaches to an unnamed lead.
//
// Driven through the exported pure functions emptyGraph, recordTaskCreate and
// recordAgentSpawn. A task subject has the form `impl: <repo> | <slug> | <type> "<name>"`
// (parseTaskSubject); the quoted name is optional.
//
// Every row is its own test, named `M4 ...`.
import { expect, test } from 'claude-code/testing'
import { emptyGraph, parseTaskSubject, recordAgentSpawn, recordTaskCreate } from '../hooks/pipeline'

const PLAN_KEY = 'repo-a|slug-a'

// M4 row 1: the named task is not consumed by an unnamed spawn, and attaches to the named lead.
test('M4 row 1: an unnamed coding-lead spawn leaves a named pending task unassigned, then cl-1 takes it', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: repo-a | slug-a | coding-lead "cl-1"')
  expect(graph.pendingTasks.length).toBe(1)
  expect(graph.pendingTasks[0].name).toBe('cl-1')
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()

  // An unnamed coding-lead spawns first.
  graph = recordAgentSpawn(graph, { agentId: 'cl-unnamed', subagentType: 'coding-lead', description: 'implement' }).graph

  // The named task must still be pending: the unnamed lead did not consume it.
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()
  expect(graph.roles[`${PLAN_KEY}|coding-lead`]).toBeUndefined()

  // The lead spawned with the matching name takes the task.
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  expect(graph.pendingTasks[0].assignedAgentId).toBe('cl-1')
  const role = graph.roles[`${PLAN_KEY}|coding-lead`]
  expect(role).toBeDefined()
  expect(role.agentIds).toEqual(['cl-1'])
  expect(role.latestName).toBe('cl-1')
})

// M4 row 2: fallback is kept; an unnamed task still attaches to an unnamed lead.
test('M4 row 2: a task created without a name attaches to an unnamed coding-lead', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: repo-a | slug-a | coding-lead')
  expect(graph.pendingTasks.length).toBe(1)
  expect(graph.pendingTasks[0].name).toBeUndefined()
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()

  graph = recordAgentSpawn(graph, { agentId: 'cl-unnamed', subagentType: 'coding-lead', description: 'implement' }).graph

  expect(graph.pendingTasks[0].assignedAgentId).toBe('cl-unnamed')
  const role = graph.roles[`${PLAN_KEY}|coding-lead`]
  expect(role).toBeDefined()
  expect(role.agentIds).toEqual(['cl-unnamed'])
})

// M4 row 3: an unnamed pending task still attaches to a named lead.
test('M4 row 3: a task created without a name attaches to a named coding-lead', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: repo-a | slug-a | coding-lead')

  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph

  expect(graph.pendingTasks[0].assignedAgentId).toBe('cl-1')
  const role = graph.roles[`${PLAN_KEY}|coding-lead`]
  expect(role).toBeDefined()
  expect(role.agentIds).toEqual(['cl-1'])
  expect(role.latestName).toBe('cl-1')
})

// M4 row 4: parseTaskSubject handles a repository path containing "|".
test('M4 row 4: parseTaskSubject parses a repository path containing a pipe', () => {
  const parsed = parseTaskSubject('impl: /work/a|b/repo | slug-a | coding-lead "cl-1"')
  expect(parsed).toEqual({
    planKey: '/work/a|b/repo|slug-a',
    repo: '/work/a|b/repo',
    slug: 'slug-a',
    subagentType: 'coding-lead',
    name: 'cl-1',
  })

  const unnamed = parseTaskSubject('impl: /work/a|b/repo | slug-a | test-lead')
  expect(unnamed).toEqual({
    planKey: '/work/a|b/repo|slug-a',
    repo: '/work/a|b/repo',
    slug: 'slug-a',
    subagentType: 'test-lead',
  })
})
