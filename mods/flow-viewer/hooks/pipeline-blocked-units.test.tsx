// Unit tests for M3 (clearing stale unmatchedBlocked and matched blocked slices on
// lead resume / clean report) and M9 (preserving unmatchedBlocked when
// promoteNoSlugRole merges onto an existing plan role).
import { expect, test } from 'claude-code/testing'
import { emptyGraph, parseUnfencedBlockedLines, recordAgentReport, recordAgentSpawn, recordTaskCreate } from './pipeline'

test('M3: resuming a coding-lead clears unmatchedBlocked and matched blocked slices', () => {
  let graph = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  graph = recordAgentSpawn(graph, { agentId: 'c-1', parentAgentId: 'cl-1', subagentType: 'coder', description: 'S1: parse' }).graph
  graph = recordAgentReport(graph, { agentId: 'c-1', parentAgentId: 'cl-1', subagentType: 'coder', status: 'failed', text: 'boom' }).graph
  graph = recordAgentReport(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    status: 'completed',
    text: 'BLOCKED: S1\nBLOCKED: S99',
  }).graph

  const roleKey = 'main|coding-lead#1'
  const sliceKey = `${roleKey}|S1`
  expect(graph.slices[sliceKey]?.blocked).toBe(true)
  expect(graph.roles[roleKey]?.unmatchedBlocked).toEqual(['S99'])

  graph = recordAgentSpawn(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    name: 'cl-1',
    description: 'implement',
    resumeAgentId: 'cl-1',
  }).graph

  expect(graph.slices[sliceKey]?.blocked).toBe(false)
  expect(graph.roles[roleKey]?.unmatchedBlocked).toBeUndefined()
  expect(graph.roles[roleKey]?.status).toBe('running')
})

test('M3: a lead reporting cleanly clears prior unmatchedBlocked without leaving a stale line', () => {
  let graph = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  graph = recordAgentReport(graph, { agentId: 'cl-1', subagentType: 'coding-lead', status: 'completed', text: 'BLOCKED: S99' }).graph
  expect(graph.roles['main|coding-lead#1']?.unmatchedBlocked).toEqual(['S99'])

  graph = recordAgentSpawn(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    name: 'cl-1',
    description: 'implement',
    resumeAgentId: 'cl-1',
  }).graph
  graph = recordAgentReport(graph, { agentId: 'cl-1', subagentType: 'coding-lead', status: 'completed', text: 'All green' }).graph
  expect(graph.roles['main|coding-lead#1']?.unmatchedBlocked).toBeUndefined()
})

test('M3: a pre-resume clean report for a lead clears old blocked slices and unmatchedBlocked on resume', () => {
  let graph = emptyGraph()
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'implement' }).graph
  graph = recordAgentSpawn(graph, { agentId: 'c-1', parentAgentId: 'cl-1', subagentType: 'coder', description: 'S1: parse' }).graph
  graph = recordAgentReport(graph, { agentId: 'c-1', parentAgentId: 'cl-1', subagentType: 'coder', status: 'completed', text: 'SLICE: S1\ndone' }).graph
  graph = recordAgentReport(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    status: 'completed',
    text: 'BLOCKED: S1\nBLOCKED: S99',
  }).graph
  // Resumed run reports cleanly before resume spawn arrives.
  graph = recordAgentReport(graph, { agentId: 'cl-1', subagentType: 'coding-lead', status: 'completed', text: 'All green' }).graph
  graph = recordAgentSpawn(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    name: 'cl-1',
    description: 'implement',
    resumeAgentId: 'cl-1',
  }).graph

  const roleKey = 'main|coding-lead#1'
  expect(graph.slices[`${roleKey}|S1`]?.blocked).toBe(false)
  expect(graph.roles[roleKey]?.unmatchedBlocked).toBeUndefined()
  expect(graph.roles[roleKey]?.status).toBe('completed')
})

test('M9: promoteNoSlugRole merges unmatchedBlocked onto an existing plan role without dropping or duplicating tokens', () => {
  let graph = emptyGraph()
  // First coding-lead attaches to plan /r|slug and records unmatched BLOCKED: S88, S99.
  graph = recordTaskCreate(graph, 'impl: /r | slug | coding-lead "cl-1"')
  graph = recordAgentSpawn(graph, { agentId: 'cl-1', subagentType: 'coding-lead', name: 'cl-1', description: 'first' }).graph
  graph = recordAgentReport(graph, {
    agentId: 'cl-1',
    subagentType: 'coding-lead',
    status: 'completed',
    text: 'BLOCKED: S88\nBLOCKED: S99',
  }).graph

  // Second coding-lead spawns before its TaskCreate (no-slug role) and reports BLOCKED: S99, S77.
  graph = recordAgentSpawn(graph, { agentId: 'cl-2', subagentType: 'coding-lead', name: 'cl-2', description: 'second' }).graph
  graph = recordAgentReport(graph, {
    agentId: 'cl-2',
    subagentType: 'coding-lead',
    status: 'completed',
    text: 'BLOCKED: S99\nBLOCKED: S77',
  }).graph

  // The takeover only applies to an active no-slug role, so re-mark cl-2's role running.
  graph.roles['main|coding-lead#1']!.status = 'running'

  // TaskCreate promotes cl-2 onto the existing /r|slug|coding-lead role.
  graph = recordTaskCreate(graph, 'impl: /r | slug | coding-lead "cl-2"')

  const role = graph.roles['/r|slug|coding-lead']
  expect(role).toBeDefined()
  expect(role?.agentIds).toEqual(['cl-1', 'cl-2'])
  expect(role?.unmatchedBlocked).toEqual(['S88', 'S99', 'S77'])
})

test('M8: an unclosed backtick fence does not swallow subsequent BLOCKED lines', () => {
  const text = [
    'Summary before truncated snippet:',
    '```ts',
    'const x = 1',
    'BLOCKED: S3 — failed twice',
    '- BLOCKED: S4',
  ].join('\n')

  expect(parseUnfencedBlockedLines(text)).toEqual(['S3', 'S4'])
})

test('M8: an unclosed tilde fence does not swallow later BLOCKED lines, while a later closed fence still suppresses its body', () => {
  const text = [
    '~~~markdown',
    'truncated example',
    '```',
    'BLOCKED: S99',
    '```',
    'BLOCKED: T2 — real blocker',
  ].join('\n')

  expect(parseUnfencedBlockedLines(text)).toEqual(['T2'])
})
