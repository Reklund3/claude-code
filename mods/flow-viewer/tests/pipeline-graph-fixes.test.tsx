// Regression tests for three pipeline.ts graph bugs.
//
// B-289  Fast-path coder empty-plan leak: recordTaskCreate calls ensurePlan only for a
//        lead-type task (coding-lead, test-lead). A non-lead task (e.g. a fast-path
//        `coder`) creates no plan, but is still held in pendingTasks (bounds-units
//        B-249 row 1 relies on that).
// B-290  Stale no-slug role takeover: recordTaskCreate skips a no-slug role whose
//        status is already finished (anything but 'running'); a running one is still
//        taken over.
// B-291  Stale slice.blocked on a fresh lead re-dispatch: when a fresh lead attaches
//        (recordAgentSpawn, status 'running') to an existing plan role, the blocked flag
//        on that role's existing slices is cleared, matching lead resume.
//
// Graphs are built only through the real record functions. Every row is its own test,
// named `B-nnn row N: ...`. Each test asserts its fixture first, so a red caused by a
// broken fixture is told apart from a red caused by the bug.
import { expect, test } from 'claude-code/testing'
import { emptyGraph, recordAgentReport, recordAgentSpawn, recordTaskCreate } from '../hooks/pipeline'

function spawn(graph: any, input: any): any {
  return recordAgentSpawn(graph, input).graph
}

function report(graph: any, input: any): any {
  return recordAgentReport(graph, input).graph
}

// B-289 row 1: a non-lead TaskCreate leaves no plan behind but stays pending.
test('B-289 row 1: a coder TaskCreate creates no plan or plan order entry, and the task stays pending', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: /r | fast | coder "k-1"')

  expect(graph.pendingTasks).toHaveLength(1)
  expect(graph.pendingTasks[0].subagentType).toBe('coder')
  expect(graph.pendingTasks[0].name).toBe('k-1')
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()

  expect(graph.plans['/r|fast']).toBeUndefined()
  expect(graph.planOrder).toEqual([])
  expect(Object.keys(graph.plans)).toEqual([])
})

// B-289 row 2: a lead-type TaskCreate still creates its plan (both lead types).
test('B-289 row 2: a coding-lead and a test-lead TaskCreate each still create their plan', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: /r | a | coding-lead "cl-1"')
  graph = recordTaskCreate(graph, 'impl: /r | b | test-lead "tl-1"')

  expect(graph.plans['/r|a']).toEqual({ key: '/r|a', repo: '/r', slug: 'a', roleKeys: [] })
  expect(graph.plans['/r|b']).toEqual({ key: '/r|b', repo: '/r', slug: 'b', roleKeys: [] })
  expect(graph.planOrder).toEqual(['/r|a', '/r|b'])
  expect(graph.pendingTasks).toHaveLength(2)
})

// B-289 row 3: a coder task next to a lead task adds no second plan.
test('B-289 row 3: a coder TaskCreate with a different slug beside a lead plan adds no plan', () => {
  let graph: any = emptyGraph()
  graph = recordTaskCreate(graph, 'impl: /r | a | coding-lead "cl-1"')
  graph = recordTaskCreate(graph, 'impl: /r | fast | coder "k-1"')

  expect(graph.planOrder).toEqual(['/r|a'])
  expect(Object.keys(graph.plans)).toEqual(['/r|a'])
  expect(graph.pendingTasks.map((t: any) => t.subagentType)).toEqual(['coding-lead', 'coder'])
})

// B-290 row 1: a completed no-slug role is not taken over by an unnamed TaskCreate.
test('B-290 row 1: a completed no-slug coding-lead is not taken over by a later unnamed TaskCreate', () => {
  let graph: any = emptyGraph()
  graph = spawn(graph, { agentId: 'cl-old', subagentType: 'coding-lead', name: 'cl-old', description: 'implement' })
  graph = report(graph, { agentId: 'cl-old', subagentType: 'coding-lead', status: 'completed', text: 'All green' })
  expect(graph.roles['main|coding-lead#1'].noSlug).toBe(true)
  expect(graph.roles['main|coding-lead#1'].status).toBe('completed')

  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead')

  expect(graph.roles['main|coding-lead#1']).toBeDefined()
  expect(graph.roles['main|coding-lead#1'].agentIds).toEqual(['cl-old'])
  expect(graph.roles['/r|s|coding-lead']).toBeUndefined()
  expect(graph.pendingTasks).toHaveLength(1)
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()
})

// B-290 row 2: a failed no-slug role with the exact same name is not taken over either.
test('B-290 row 2: a failed no-slug coding-lead with the same name is not taken over by a named TaskCreate', () => {
  let graph: any = emptyGraph()
  graph = spawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  graph = report(graph, { agentId: 'cl-1', subagentType: 'coding-lead', status: 'failed', text: 'boom' })
  expect(graph.roles['main|coding-lead#1'].noSlug).toBe(true)
  expect(graph.roles['main|coding-lead#1'].status).toBe('failed')

  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead "cl-1"')

  expect(graph.roles['main|coding-lead#1']).toBeDefined()
  expect(graph.roles['/r|s|coding-lead']).toBeUndefined()
  expect(graph.pendingTasks).toHaveLength(1)
  expect(graph.pendingTasks[0].assignedAgentId).toBeUndefined()
})

// B-290 row 3: a running no-slug role is still taken over (the pre-TaskCreate spawn case).
test('B-290 row 3: a running no-slug coding-lead is still taken over by its TaskCreate', () => {
  let graph: any = emptyGraph()
  graph = spawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  expect(graph.roles['main|coding-lead#1'].noSlug).toBe(true)
  expect(graph.roles['main|coding-lead#1'].status).toBe('running')

  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead "cl-1"')

  expect(graph.roles['main|coding-lead#1']).toBeUndefined()
  expect(graph.roles['/r|s|coding-lead']).toBeDefined()
  expect(graph.roles['/r|s|coding-lead'].agentIds).toEqual(['cl-1'])
  expect(graph.pendingTasks).toHaveLength(1)
  expect(graph.pendingTasks[0].assignedAgentId).toBe('cl-1')
})

// B-290 row 4: with an older running role and a newer finished one, the running one is taken.
test('B-290 row 4: an unnamed TaskCreate skips the newer finished no-slug role and takes the older running one', () => {
  let graph: any = emptyGraph()
  graph = spawn(graph, { agentId: 'cl-a', subagentType: 'coding-lead', description: 'implement' })
  graph = spawn(graph, { agentId: 'cl-b', subagentType: 'coding-lead', description: 'implement' })
  graph = report(graph, { agentId: 'cl-b', subagentType: 'coding-lead', status: 'completed', text: 'All green' })
  expect(graph.roles['main|coding-lead#1'].status).toBe('running')
  expect(graph.roles['main|coding-lead#2'].status).toBe('completed')

  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead')

  expect(graph.pendingTasks).toHaveLength(1)
  expect(graph.pendingTasks[0].assignedAgentId).toBe('cl-a')
  expect(graph.roles['/r|s|coding-lead'].agentIds).toEqual(['cl-a'])
  expect(graph.roles['main|coding-lead#2']).toBeDefined()
  expect(graph.roles['main|coding-lead#2'].agentIds).toEqual(['cl-b'])
})

// A plan role (lead `leadId`, plan `slug`) whose coders failed on each slice id, then
// the lead reported BLOCKED for each id: every slice ends up blocked, the role completed.
function blockedPlan(graph: any, slug: string, leadId: string, sliceIds: string[]): any {
  let g = recordTaskCreate(graph, `impl: /r | ${slug} | coding-lead "${leadId}"`)
  g = spawn(g, { agentId: leadId, subagentType: 'coding-lead', name: leadId, description: 'implement' })
  for (const sid of sliceIds) {
    const coderId = `${leadId}-${sid}`
    g = spawn(g, { agentId: coderId, parentAgentId: leadId, subagentType: 'coder', description: `${sid}: work` })
    g = report(g, { agentId: coderId, parentAgentId: leadId, subagentType: 'coder', status: 'failed', text: 'boom' })
  }
  return report(g, {
    agentId: leadId,
    subagentType: 'coding-lead',
    status: 'completed',
    text: sliceIds.map(s => `BLOCKED: ${s}`).join('\n'),
  })
}

// B-291 row 1: a fresh lead attaching to the plan role clears the blocked slice.
test('B-291 row 1: a fresh coding-lead attaching to an existing plan role clears slice.blocked on its slice', () => {
  let graph: any = blockedPlan(emptyGraph(), 's', 'cl-1', ['S1'])
  const roleKey = '/r|s|coding-lead'
  const sliceKey = `${roleKey}|S1`
  expect(graph.roles[roleKey].status).toBe('completed')
  expect(graph.slices[sliceKey].blocked).toBe(true)

  // A fresh lead cl-2 is dispatched for the same plan.
  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead "cl-2"')
  graph = spawn(graph, { agentId: 'cl-2', subagentType: 'coding-lead', name: 'cl-2', description: 'implement again' })

  expect(graph.roles[roleKey].agentIds).toEqual(['cl-1', 'cl-2'])
  expect(graph.roles[roleKey].status).toBe('running')
  expect(graph.slices[sliceKey].blocked).toBe(false)
})

// B-291 row 2: every slice of the role is cleared; another plan's blocked slice is not.
test('B-291 row 2: all slices of the attached role are cleared and another plan keeps its blocked slice', () => {
  let graph: any = blockedPlan(emptyGraph(), 's', 'cl-1', ['S1', 'S2'])
  graph = blockedPlan(graph, 'other', 'cl-9', ['T1'])
  expect(graph.slices['/r|s|coding-lead|S1'].blocked).toBe(true)
  expect(graph.slices['/r|s|coding-lead|S2'].blocked).toBe(true)
  expect(graph.slices['/r|other|coding-lead|T1'].blocked).toBe(true)

  graph = recordTaskCreate(graph, 'impl: /r | s | coding-lead "cl-2"')
  graph = spawn(graph, { agentId: 'cl-2', subagentType: 'coding-lead', name: 'cl-2', description: 'implement again' })

  expect(graph.slices['/r|s|coding-lead|S1'].blocked).toBe(false)
  expect(graph.slices['/r|s|coding-lead|S2'].blocked).toBe(false)
  expect(graph.slices['/r|other|coding-lead|T1'].blocked).toBe(true)
})
