// Tests for the resumed status of the flow-viewer pipeline pane (task
// flow-viewer-h3-m3-order, M3/H3): B-228 (a resumed specialist clears its
// BLOCKED slice), B-229 (a resumed role drops its old first line; table-driven,
// one test per Examples row), B-230 (a report after the resume sets the first
// line again), B-257 (a pre-resume report wins on resume), and M3 lead-resume
// blocked clearing.
//
// The pane harness helpers are copied from hooks/slice-tracking.test.tsx (it is
// not edited) and the tests drive the real pane through `register`. A resume is
// a spawn with `resume: { agentId }` for the agent that already reported.
// "The role line" is the first Text of the role node without its leading spaces;
// "the slice row" the same for the slice node; "the bottom border" is row 4 of
// the card (`╰─ <type> · <status> ──╯`).
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, elems, findKey, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('tool.call', () => ({ ref: 0, text: 'ok', result: {} }))

  return h
}

function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }
  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string, over: any = {}) {
  return $.agent.report({
    agentId,
    subagentType: 'coder',
    provider: PROVIDER,
    status,
    text,
    ...over,
  })
}

const show = (surface: string, what: string, value: unknown) => `(${surface}) ${what} = ${JSON.stringify(value)}`

// The first Text of a role or slice node, without its leading spaces.
const lineOf = (node: any): string => (node === undefined ? '(no node)' : textOf(elems(node)[0]).replace(/^ +/, ''))

// A card's rows: 0 top border, 1 description, 2 and 3 the message, 4 bottom
// border, which carries `<type> · <status>` at the left.
const bottomBorder = (width: number, left: string) => `╰─ ${left} ${'─'.repeat(width - left.length - 5)}╯`
const cardRows = (tree: any, id: string): string[] => {
  const card = findKey(tree, `card-${id}`)

  return card === undefined ? [] : textOf(card).split('\n')
}

const SLICE_KEY = 'slice-main|coding-lead#1|S3'

// ---- B-228 ----
// Scenario: A resumed specialist clears its BLOCKED slice
test('B-228: coding-lead "cl-1" dispatched coder "c-1" on "S3: parse", c-1 failed and cl-1 reported "BLOCKED: S3"; c-1 is resumed -> the slice row reads "slice S3 · running"', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'c-1', 'failed', 'error')
  await report($, 'cl-1', 'completed', 'BLOCKED: S3', { subagentType: 'coding-lead' })

  // Given: the slice reads BLOCKED before the resume.
  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'slice row before the resume', lineOf(findKey(tree, SLICE_KEY)))).toBe(
      show(surface, 'slice row before the resume', 'slice S3 · BLOCKED'),
    )
  })

  await spawn($, h, 'c-1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S3: parse',
    prompt: 'again',
    resume: { agentId: 'c-1' },
  })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'slice row', lineOf(findKey(tree, SLICE_KEY)))).toBe(show(surface, 'slice row', 'slice S3 · running'))
  })
})

// ---- B-229 ----
// Scenario Outline: A resumed role drops its old first line
type ResumeRow = { type: string; roleKey: string; text: string }
const B229_ROWS: ResumeRow[] = [
  { type: 'architect', roleKey: 'role-main|architect', text: 'STATUS: BLOCKED-AMBIGUOUS' },
  { type: 'test-lead', roleKey: 'role-main|test-lead#1', text: 'TEST-STATUS: GAPS' },
]

// Spawns "x-1" as `row.type` under the main loop and has it report `text`.
async function reportedRole($: any, h: any, row: ResumeRow) {
  await start($)
  await spawn($, h, 'x-1', { subagentType: row.type, description: 'work', name: 'x-1' })
  await report($, 'x-1', 'completed', `${row.text}\nbody`, { subagentType: row.type })
}

const resumeRole = ($: any, h: any, row: ResumeRow) =>
  spawn($, h, 'x-1', { subagentType: row.type, description: 'work', name: 'x-1', prompt: 'again', resume: { agentId: 'x-1' } })

B229_ROWS.forEach((row, at) => {
  test(`B-229 row ${at + 1}: ${row.type} "x-1" reported "${row.text}"; "x-1" is resumed -> the role line ends "· running" and the bottom border reads "${row.type} · running"`, async ($, on) => {
    const h = harness($, on)
    await reportedRole($, h, row)

    // Given: the role line carries the first line before the resume.
    await eachSurface($, (tree, surface) => {
      const line = lineOf(findKey(tree, row.roleKey))
      expect(show(surface, 'role line before the resume', line.includes(row.text))).toBe(
        show(surface, 'role line before the resume', true),
      )
    })

    await resumeRole($, h, row)

    await eachSurface($, (tree, surface) => {
      const line = lineOf(findKey(tree, row.roleKey))
      expect(show(surface, 'role line ends "· running"', line.endsWith('· running'))).toBe(
        show(surface, 'role line ends "· running"', true),
      )
      expect(show(surface, 'role line keeps the old first line', line.includes(row.text))).toBe(
        show(surface, 'role line keeps the old first line', false),
      )
      expect(show(surface, 'bottom border', cardRows(tree, 'x-1')[4])).toBe(
        show(surface, 'bottom border', bottomBorder(40 - LANE, `${row.type} · running`)),
      )
    })
  })
})

// ---- B-230 ----
// Scenario: A report after the resume sets the first line again (the test-lead
// row of B-229).
//
// A completed test-lead whose first line is "TEST-STATUS: READY" is hidden from
// the pane (B-185), so its role line would be unobservable. The test-lead
// therefore also has a slice that stays drawn: its test-writer "w-1" on
// "T-01: tests" never reports, so the attempt stays visible (B-148) and keeps
// the role node on the pane without touching the first line under test.
test('B-230: test-lead "x-1" reported "TEST-STATUS: GAPS" and was resumed; "x-1" reports "TEST-STATUS: READY" -> the role line reads "TEST-STATUS: READY"', async ($, on) => {
  const h = harness($, on)
  const row = B229_ROWS[1]!
  await start($)
  await spawn($, h, 'x-1', { subagentType: 'test-lead', description: 'work', name: 'x-1' })
  await spawn($, h, 'w-1', { subagentType: 'test-writer', parentAgentId: 'x-1', description: 'T-01: tests' })
  await report($, 'x-1', 'completed', 'TEST-STATUS: GAPS\nbody', { subagentType: 'test-lead' })

  // Given: the test-lead row of B-229 (the role line carries the first line).
  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'role line before the resume', lineOf(findKey(tree, row.roleKey)).endsWith('· TEST-STATUS: GAPS'))).toBe(
      show(surface, 'role line before the resume', true),
    )
  })

  await resumeRole($, h, row)

  await report($, 'x-1', 'completed', 'TEST-STATUS: READY\nbody', { subagentType: 'test-lead' })

  await eachSurface($, (tree, surface) => {
    const line = lineOf(findKey(tree, row.roleKey))
    expect(show(surface, 'role line shows the new first line', line.endsWith('· TEST-STATUS: READY'))).toBe(
      show(surface, 'role line shows the new first line', true),
    )
    expect(show(surface, 'role line shows the old first line', line.includes('TEST-STATUS: GAPS'))).toBe(
      show(surface, 'role line shows the old first line', false),
    )
  })
})

// ---- B-257 ----
// Scenario Outline: A report that arrives before the resume is recorded wins
// (rows 2 and 3). The report comes after the first report and before the spawn
// that carries `resume`.
test('B-257 row 2: architect "x-1" reported "STATUS: BLOCKED-AMBIGUOUS", its resumed run reported "STATUS: DESIGN" before the resume is recorded -> the bottom border reads "architect · completed" and the message "◀ STATUS: DESIGN"', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'x-1', { subagentType: 'architect', description: 'work', name: 'x-1' })
  await report($, 'x-1', 'completed', 'STATUS: BLOCKED-AMBIGUOUS\nbody', { subagentType: 'architect' })
  await report($, 'x-1', 'completed', 'STATUS: DESIGN\nbody', { subagentType: 'architect' })
  await spawn($, h, 'x-1', { subagentType: 'architect', description: 'work', name: 'x-1', prompt: 'again', resume: { agentId: 'x-1' } })

  await eachSurface($, (tree, surface) => {
    const rows = cardRows(tree, 'x-1')
    expect(show(surface, 'bottom border', rows[4])).toBe(
      show(surface, 'bottom border', bottomBorder(40 - LANE, 'architect · completed')),
    )
    expect(show(surface, 'message row contains "◀ STATUS: DESIGN"', (rows[2] ?? '').includes('◀ STATUS: DESIGN'))).toBe(
      show(surface, 'message row contains "◀ STATUS: DESIGN"', true),
    )
  })
})

test('B-257 row 3: coder "c-1" on "S3: parse" failed, its resumed run reported "SLICE: S3\\ndone" before the resume is recorded -> the pane has no node "slice-main|coding-lead#1|S3" and the c-1 card reads "coder · completed"', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'c-1', 'failed', 'error')
  await report($, 'c-1', 'completed', 'SLICE: S3\ndone')
  await spawn($, h, 'c-1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S3: parse',
    prompt: 'again',
    resume: { agentId: 'c-1' },
  })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'slice node', findKey(tree, SLICE_KEY))).toBe(show(surface, 'slice node', undefined))
    expect(show(surface, 'bottom border starts', (cardRows(tree, 'c-1')[4] ?? '(no row)').startsWith('╰─ coder · completed '))).toBe(
      show(surface, 'bottom border starts', true),
    )
  })
})

// ---- M3 follow-up: lead resume clears matched blocked slices and unmatchedBlocked ----
test('M3: resuming a coding-lead clears its matched BLOCKED slice and BLOCKED (unmatched) row on the pane', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'c-1', 'failed', 'error')
  await report($, 'cl-1', 'completed', 'BLOCKED: S3\nBLOCKED: S99', { subagentType: 'coding-lead' })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'slice before resume', lineOf(findKey(tree, SLICE_KEY)))).toBe(
      show(surface, 'slice before resume', 'slice S3 · BLOCKED'),
    )
    expect(show(surface, 'unmatched before resume', textOf(findKey(tree, 'role-main|coding-lead#1')).includes('BLOCKED (unmatched): S99'))).toBe(
      show(surface, 'unmatched before resume', true),
    )
  })

  await spawn($, h, 'cl-1', {
    subagentType: 'coding-lead',
    description: 'implement',
    name: 'cl-1',
    prompt: 'continue',
    resume: { agentId: 'cl-1' },
  })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'slice after resume', lineOf(findKey(tree, SLICE_KEY)))).toBe(
      show(surface, 'slice after resume', 'slice S3 · failed'),
    )
    expect(show(surface, 'unmatched after resume', textOf(findKey(tree, 'role-main|coding-lead#1')).includes('BLOCKED (unmatched)'))).toBe(
      show(surface, 'unmatched after resume', false),
    )
  })
})
