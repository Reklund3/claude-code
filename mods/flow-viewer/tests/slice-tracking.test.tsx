// Tests for flow-viewer Phase 4: slice IDs on cards, attempt tracking within a
// session (including across card expiry and resumes), plan-slug grouping via
// TaskCreate, report first-line & unfenced BLOCKED reconciliation, and SLICE:
// mismatch detection.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, cardLine, drawPane, eachSurface, findKey, paneProps, start, textOf } from './harness'
import {
  parseFirstLineStatus,
  parseSlicePrefix,
  parseSpecialistSliceLine,
  parseTaskSubject,
  parseUnfencedBlockedLines,
} from '../hooks/pipeline'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

// Card widths: the pane is 40 columns by default (60 for paneProps(60)); a card at depth d is
// columns - LANE * d wide. Depth 1 hangs under Boss; a specialist under a lead is depth 2.
const DEPTH1_WIDTH = 40 - LANE
const DEPTH2_WIDTH = 40 - 2 * LANE
const WIDE_DEPTH2_WIDTH = 60 - 2 * LANE

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.taskCounter = 0
  h.taskDeny = false

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'TaskCreate') {
      if (h.taskDeny) return { deny: 'disabled' }
      h.taskCounter += 1
      return {
        ref: h.taskCounter,
        text: `Created task #${h.taskCounter}`,
        result: {
          task: {
            id: String(h.taskCounter),
            subject: e.subject,
            description: e.description ?? '',
          },
        },
      }
    }
    return { ref: 0, text: 'ok', result: {} }
  })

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

function taskCreate($: any, subject: string) {
  return $.tool.call({
    tool: 'TaskCreate',
    subject,
    description: 'track run',
  } as any)
}

function cardLines(tree: any, id: string): string[] {
  const card = findKey(tree, `card-${id}`)
  return card ? textOf(card).split('\n') : []
}

// A card's rows: 0 top border, 1 description (a specialist shows
// `<slice> · #<n> · <assignment>`), 2 and 3 the message, 4 bottom border, which
// carries `<type> · <status>` at the left. `╰─ L ─…─╯`, at least one dash after L.
const bottomBorder = (width: number, left: string) => `╰─ ${left} ${'─'.repeat(width - left.length - 5)}╯`

// ---- Pure parsing unit tests ----

test('parseTaskSubject parses boss impl subjects', () => {
  expect(parseTaskSubject('impl: /r | flow-viewer | coding-lead "cl-1"')).toEqual({
    planKey: '/r|flow-viewer',
    repo: '/r',
    slug: 'flow-viewer',
    subagentType: 'coding-lead',
    name: 'cl-1',
  })
  expect(parseTaskSubject('impl: /Users/a/my repo | phase-4 | test-lead "tl-1"')).toEqual({
    planKey: '/Users/a/my repo|phase-4',
    repo: '/Users/a/my repo',
    slug: 'phase-4',
    subagentType: 'test-lead',
    name: 'tl-1',
  })
  expect(parseTaskSubject('regular task subject')).toBeUndefined()
})

test('parseSlicePrefix extracts slice ID and assignment without guessing', () => {
  expect(parseSlicePrefix('S3: parse header')).toEqual({ sliceId: 'S3', assignment: 'parse header' })
  expect(parseSlicePrefix('T-01: write tests')).toEqual({ sliceId: 'T-01', assignment: 'write tests' })
  expect(parseSlicePrefix('S3:')).toEqual({ sliceId: 'S3', assignment: '' })
  expect(parseSlicePrefix('fix parser')).toBeUndefined()
  expect(parseSlicePrefix('fix the bug: parser')).toBeUndefined()
  expect(parseSlicePrefix('https://example.com')).toBeUndefined()
  expect(parseSlicePrefix('')).toBeUndefined()
})

test('parseFirstLineStatus and parseSpecialistSliceLine handle BOM and CRLF', () => {
  expect(parseFirstLineStatus('architect', '\uFEFFSTATUS: BLOCKED-AMBIGUOUS\r\nQuestion?')).toBe('STATUS: BLOCKED-AMBIGUOUS')
  expect(parseFirstLineStatus('test-lead', 'TEST-STATUS: READY\n## Verification')).toBe('TEST-STATUS: READY')
  expect(parseFirstLineStatus('architect', 'Done building')).toBeUndefined()
  expect(parseSpecialistSliceLine('SLICE: T2 (tw)\nFiles:')).toBe('T2')
  expect(parseSpecialistSliceLine('SLICE: S3\nSummary')).toBe('S3')
  expect(parseSpecialistSliceLine('No slice header')).toBeUndefined()
})

test('parseUnfencedBlockedLines ignores fenced code blocks and nested fences', () => {
  const reportText = [
    'TEST-STATUS: BLOCKED',
    '```markdown',
    'BLOCKED: T2',
    '```',
    '~~~~markdown',
    '```',
    'BLOCKED: T5',
    '```',
    'BLOCKED: T6',
    '~~~~',
    '````markdown',
    '```',
    'BLOCKED: T7',
    '```',
    '````',
    '~~~',
    '- BLOCKED: T3',
    '~~~',
    'BLOCKED: S3 — failed twice',
    '- BLOCKED: T4',
  ].join('\n')

  expect(parseUnfencedBlockedLines(reportText)).toEqual(['S3', 'T4'])
})

// ---- Phase 4 sequence 1: Slice IDs on existing cards (Task tools disabled) ----

test('Phase 4.1 specialist dispatches under leads show slice ID and assignment with Task tools disabled', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header', prompt: 'parse' })
  await spawn($, h, 'c-2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'fix parser', prompt: 'Slice S99 in prompt' })

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T1: test header' })
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'Design: cards' })

  await eachSurface($, tree => {
    expect(cardLines(tree, 'c-1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'c-1')[1]).toBe(cardLine('S3 · #1 · parse header', DEPTH2_WIDTH))

    // An unlabelled specialist shows `slice ?`; the attempt number is not pinned here.
    expect(cardLines(tree, 'c-2')[1]).toMatch(/^│ slice \? · (#\d+ · )?fix parser\s*│$/)
    expect(cardLines(tree, 'c-2')[1]).not.toContain('S99')
    expect(findKey(tree, 'slice-main|coding-lead#1|S99')).toBeUndefined()

    expect(cardLines(tree, 'tw-1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'test-writer · running'))
    expect(cardLines(tree, 'tw-1')[1]).toBe(cardLine('T1 · #1 · test header', DEPTH2_WIDTH))

    // Non-specialist architect does not strip ':' or add slice prefix
    expect(cardLines(tree, 'arch-1')[1]).toBe(cardLine('Design: cards', DEPTH1_WIDTH))

    // Task tools disabled: leads marked (no slug) and kept separate
    expect(textOf(findKey(tree, 'role-main|coding-lead#1'))).toContain('(no slug)')
    expect(textOf(findKey(tree, 'role-main|test-lead#2'))).toContain('(no slug)')
  })
})

// ---- Phase 4 sequence 2: Attempt tracking, resumes, and expired metadata retention ----

test('B-64 New Eyes re-dispatch creates a second attempt and supersedes the first, even after expiry', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'a1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })
  await report($, 'a1', 'completed', 'done first pass')

  // Expire a1's visible card after 10 seconds
  await clock.advance(10_000)
  await eachSurface($, tree => {
    expect(findKey(tree, 'card-a1')).toBeUndefined()
  })

  // Spawn fresh retry a2 for S3
  await spawn($, h, 'a2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })

  await eachSurface($, tree => {
    const sliceBox = findKey(tree, 'slice-main|coding-lead#1|S3')
    expect(sliceBox).toBeDefined()
    const sliceText = textOf(sliceBox)
    expect(sliceText).toContain('slice S3 · retried x2')
    expect(findKey(sliceBox, 'attempt-a1')).toBeUndefined()
    expect(sliceText).toContain('#2 coder disp a2 · running')

    expect(cardLines(tree, 'a2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'a2')[1]).toBe(cardLine('S3 · #2 · parse header', DEPTH2_WIDTH))
  })
})

test('B-64 When both attempts are still visible, superseded shows on card a1', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'a1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })
  await report($, 'a1', 'completed', 'done')
  await spawn($, h, 'a2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })

  await eachSurface($, tree => {
    expect(cardLines(tree, 'a1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · superseded'))
    expect(cardLines(tree, 'a1')[1]).toBe(cardLine('S3 · #1 · parse header', DEPTH2_WIDTH))
    expect(cardLines(tree, 'a2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'a2')[1]).toBe(cardLine('S3 · #2 · parse header', DEPTH2_WIDTH))
  })
})

test('B-65 A reused agent name does not merge attempts', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'b1', { subagentType: 'test-writer', parentAgentId: 'tl-1', name: 'tw', description: 'T1: parse' })
  await report($, 'b1', 'failed', 'error', { subagentType: 'test-writer' })
  await spawn($, h, 'b2', { subagentType: 'test-writer', parentAgentId: 'tl-1', name: 'tw', description: 'T1: parse' })

  await eachSurface($, tree => {
    const sliceBox = findKey(tree, 'slice-main|test-lead#1|T1')
    const sliceText = textOf(sliceBox)
    expect(sliceText).toContain('#1 test-writer "tw" disp b1 · failed')
    expect(sliceText).toContain('#2 test-writer "tw" disp b2 · running')
    expect(sliceText).toContain('retried x2')
  })
})

test('B-66 Resuming an agent keeps the same attempt even after card expiry', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'a1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: header' })
  await report($, 'a1', 'completed', 'done')
  await clock.advance(10_000)

  await spawn($, h, 'a1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S1: header',
    prompt: 'follow-on slice',
    resume: { agentId: 'a1' },
  })

  await eachSurface($, tree => {
    const sliceBox = findKey(tree, 'slice-main|coding-lead#1|S1')
    const sliceText = textOf(sliceBox)
    expect(sliceText).toContain('slice S1 · running')
    expect(sliceText).toContain('#1 coder disp a1 · running')
    expect(sliceText).not.toContain('#2')
    expect(cardLines(tree, 'a1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'a1')[1]).toBe(cardLine('S1 · #1 · header', DEPTH2_WIDTH))
  })
})

// ---- Phase 4 sequence 3: Plan-slug grouping, carry-over, report status & BLOCKED ----

test('B-62 An architect hand-back sets the role status from its first line', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'completed', 'STATUS: BLOCKED-AMBIGUOUS\n1. Which command?', { subagentType: 'architect' })

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-main|architect'))).toContain('STATUS: BLOCKED-AMBIGUOUS')
    expect(textOf(findKey(tree, 'card-arch-1'))).toContain('STATUS: BLOCKED-AMBIGUOUS')
  }, paneProps(60))
})

test('B-63 TaskCreate slug groups lead under its plan regardless of dispatch order', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })

  // Also test TaskCreate arriving right after spawn for test-lead
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-1"')

  await eachSurface($, tree => {
    const planBox = findKey(tree, 'plan-/r|flow-viewer')
    expect(planBox).toBeDefined()
    expect(textOf(planBox)).toContain('plan /r|flow-viewer')
    expect(findKey(planBox, 'role-/r|flow-viewer|coding-lead')).toBeDefined()
    expect(findKey(planBox, 'role-/r|flow-viewer|test-lead')).toBeDefined()
  })
})

test('B-67 and B-68 Unfenced BLOCKED stops a slice while fenced BLOCKED is ignored', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-3', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await spawn($, h, 'c-4', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S4: format' })
  await report($, 'c-4', 'completed', 'ok')
  await report($, 'cl-1', 'completed', 'Summary\nBLOCKED: S3 — same error x2\nBLOCKED: S99', { subagentType: 'coding-lead' })

  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-1"')
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-2', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T2: parser' })

  // While the test lead runs, its role and slice are recorded and drawn.
  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-/r|flow-viewer|test-lead'))).toContain('test-lead "tl-1" · running')
    expect(textOf(findKey(tree, 'slice-/r|flow-viewer|test-lead|T2'))).toContain('slice T2')
  })

  await report($, 'tw-2', 'completed', 'SLICE: T2 (tw)', { subagentType: 'test-writer' })
  await report($, 'tl-1', 'completed', [
    'TEST-STATUS: READY',
    '## Verification',
    '```',
    'BLOCKED: T2',
    '```',
  ].join('\n'), { subagentType: 'test-lead' })

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S3'))).toContain('slice S3 · BLOCKED')
    expect(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S4')).toBeUndefined()
    expect(textOf(findKey(tree, 'role-/r|flow-viewer|coding-lead'))).toContain('BLOCKED (unmatched): S99')

    expect(findKey(tree, 'slice-/r|flow-viewer|test-lead|T2')).toBeUndefined()
    expect(findKey(tree, 'role-/r|flow-viewer|test-lead')).toBeUndefined()
  })
})

test('B-69 Replacement lead on same slug attaches to existing slice nodes and continues attempt numbering', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'a1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'a1', 'failed', 'err 1')
  await spawn($, h, 'a2', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'a2', 'failed', 'err 1')
  await report($, 'cl-1', 'completed', 'BLOCKED: S3', { subagentType: 'coding-lead' })

  // Second coding-lead on same plan slug
  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-2"')
  await spawn($, h, 'cl-2', { subagentType: 'coding-lead', description: 're-implement', name: 'cl-2' })

  await eachSurface($, tree => {
    const s3 = textOf(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S3'))
    expect(s3).toContain('slice S3 · retried x2')
    expect(s3).toContain('#1 coder disp a1')
    expect(s3).toContain('#2 coder disp a2')
  })

  await spawn($, h, 'a3', { subagentType: 'coder', parentAgentId: 'cl-2', description: 'S3: parse' })

  await eachSurface($, tree => {
    const s3 = textOf(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S3'))
    expect(s3).toContain('slice S3 · retried x3')
    expect(s3).toContain('#3 coder disp a3 · running')
    expect(cardLines(tree, 'a3')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'a3')[1]).toBe(cardLine('S3 · #3 · parse', DEPTH2_WIDTH))
  })
})

test('B-70 Test-lead and coding-lead slices with the same ID stay separate', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | test-lead "tl-1"')
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'S1: test' })

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'code', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: code' })

  await eachSurface($, tree => {
    const tlSlice = findKey(tree, 'slice-/r|flow-viewer|test-lead|S1')
    const clSlice = findKey(tree, 'slice-/r|flow-viewer|coding-lead|S1')
    expect(tlSlice).toBeDefined()
    expect(clSlice).toBeDefined()
    expect(textOf(tlSlice)).toContain('disp tw-1')
    expect(textOf(tlSlice)).not.toContain('disp c-1')
    expect(textOf(clSlice)).toContain('disp c-1')
    expect(textOf(clSlice)).not.toContain('disp tw-1')
  })
})

test('B-71 A SLICE line that disagrees with description re-files the attempt and flags slice mismatch', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T1: parse' })
  const delivered = await report($, 'tw-1', 'completed', 'SLICE: T2 (tw)\nFiles:\n- x.test.ts', { subagentType: 'test-writer' })

  // B-76: viewer never alters reports
  expect(delivered).toEqual({ text: 'SLICE: T2 (tw)\nFiles:\n- x.test.ts' })

  await eachSurface($, tree => {
    expect(findKey(tree, 'slice-main|test-lead#1|T1')).toBeUndefined()
    expect(findKey(tree, 'slice-main|test-lead#1|T2')).toBeUndefined()
    expect(textOf(findKey(tree, 'card-tw-1'))).toContain('T2')
    expect(textOf(findKey(tree, 'card-tw-1'))).toContain('slice mismatch (T1)')
  }, paneProps(60))

  // A retry for T2 makes the slice visible again with its running attempt
  await spawn($, h, 'tw-2', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T2: parse' })

  await eachSurface($, tree => {
    const t2 = findKey(tree, 'slice-main|test-lead#1|T2')
    expect(t2).toBeDefined()
    expect(textOf(t2)).toContain('#2 test-writer disp tw-2 · running')
  })
})

test('Unlabelled slice ? specialist is filed under SLICE from report without mismatch', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'tw-1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'parse helper' })
  await report($, 'tw-1', 'completed', 'SLICE: T2 (tw)', { subagentType: 'test-writer' })

  await eachSurface($, tree => {
    expect(findKey(tree, 'slice-main|test-lead#1|T2')).toBeUndefined()
    expect(cardLines(tree, 'tw-1')[1]).toBe(cardLine('T2 · #1 · parse helper', DEPTH2_WIDTH))
  })
})

test('Failed or denied TaskCreate creates no plan and hot reload preserves slice metadata', async ($, on) => {
  const h = harness($, on)
  await start($)

  h.taskDeny = true
  const denied = await taskCreate($, 'impl: /r | bad-plan | coding-lead "cl-1"').catch((err: unknown) => err)
  expect(denied).toBeDefined()

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse header' })

  h.agents = [
    {
      id: 'cl-1',
      name: 'cl-1',
      description: 'implement',
      type: 'coding-lead',
      status: 'running',
      kind: 'local_agent',
      taskStatus: 'running',
      label: 'implement',
      startTime: 1,
      cwd: '/',
      tokenCount: 0,
      tokenSamples: [],
      hasRow: true,
    },
    {
      id: 'c-1',
      parentId: 'cl-1',
      description: 'S3: parse header',
      type: 'coder',
      status: 'running',
      kind: 'local_agent',
      taskStatus: 'running',
      label: 'S3: parse header',
      startTime: 2,
      cwd: '/',
      tokenCount: 0,
      tokenSamples: [],
      hasRow: true,
    },
  ]
  await start($)

  await eachSurface($, tree => {
    expect(findKey(tree, 'plan-/r|bad-plan')).toBeUndefined()
    expect(textOf(findKey(tree, 'role-main|coding-lead#1'))).toContain('(no slug)')
    expect(cardLines(tree, 'c-1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'c-1')[1]).toBe(cardLine('S3 · #1 · parse header', DEPTH2_WIDTH))
  })
})

test('P1 Reused lead name spawning before TaskCreate attaches to its own new plan', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | plan-a | coding-lead "cl-1"')
  await spawn($, h, 'lead-1', { subagentType: 'coding-lead', description: 'plan a', name: 'cl-1' })

  // Second lead with reused name "cl-1" spawns BEFORE plan-b's TaskCreate
  await spawn($, h, 'lead-2', { subagentType: 'coding-lead', description: 'plan b', name: 'cl-1' })
  await taskCreate($, 'impl: /r | plan-b | coding-lead "cl-1"')
  await spawn($, h, 'c-b1', { subagentType: 'coder', parentAgentId: 'lead-2', description: 'S1: work on b' })

  await eachSurface($, tree => {
    const planA = findKey(tree, 'plan-/r|plan-a')
    const planB = findKey(tree, 'plan-/r|plan-b')
    expect(planA).toBeDefined()
    expect(planB).toBeDefined()
    expect(findKey(planA, 'slice-/r|plan-a|coding-lead|S1')).toBeUndefined()
    expect(findKey(planB, 'slice-/r|plan-b|coding-lead|S1')).toBeDefined()
    expect(textOf(findKey(planB, 'slice-/r|plan-b|coding-lead|S1'))).toContain('disp c-b1')
  })
})

test('P1 Late SLICE correction preserves spawn order and supersedes older attempt, not newer one', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'a1', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T1: parse' })
  await spawn($, h, 'a2', { subagentType: 'test-writer', parentAgentId: 'tl-1', description: 'T2: parse' })
  await report($, 'a2', 'completed', 'SLICE: T2 (tw)', { subagentType: 'test-writer' })

  // Older attempt a1 reports late with SLICE: T2
  await report($, 'a1', 'completed', 'SLICE: T2 (tw)', { subagentType: 'test-writer' })

  await eachSurface($, tree => {
    expect(findKey(tree, 'slice-main|test-lead#1|T2')).toBeUndefined()
    expect(cardLines(tree, 'a1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'test-writer · superseded'))
    expect(cardLines(tree, 'a1')[1]?.startsWith('│ T2 · #1 · ')).toBe(true)
    expect(cardLines(tree, 'a2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'test-writer · completed'))
    expect(cardLines(tree, 'a2')[1]).toBe(cardLine('T2 · #2 · parse', DEPTH2_WIDTH))
  })
})

test('P2 Specialist eligibility restricts slice tracking to each lead allowed specialists (live and rebuild)', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'gp-1', { subagentType: 'general-purpose', parentAgentId: 'cl-1', description: 'S1: helper' })

  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await spawn($, h, 'c-bad', { subagentType: 'coder', parentAgentId: 'tl-1', description: 'T1: wrong' })
  await spawn($, h, 'gw-1', { subagentType: 'gherkin-writer', parentAgentId: 'tl-1', description: 'T2: feature' })
  await spawn($, h, 'pt-1', { subagentType: 'parameter-tester', parentAgentId: 'tl-1', description: 'T3: table' })

  await eachSurface($, tree => {
    expect(cardLines(tree, 'gp-1')[4]).toBe(bottomBorder(WIDE_DEPTH2_WIDTH, 'general-purpose · running'))
    expect(cardLines(tree, 'gp-1')[1]).toBe(cardLine('S1: helper', WIDE_DEPTH2_WIDTH))
    expect(cardLines(tree, 'c-bad')[4]).toBe(bottomBorder(WIDE_DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'c-bad')[1]).toBe(cardLine('T1: wrong', WIDE_DEPTH2_WIDTH))
    expect(findKey(tree, 'attempt-gp-1')).toBeUndefined()
    expect(findKey(tree, 'attempt-c-bad')).toBeUndefined()

    expect(cardLines(tree, 'gw-1')[4]).toBe(bottomBorder(WIDE_DEPTH2_WIDTH, 'gherkin-writer · running'))
    expect(cardLines(tree, 'gw-1')[1]).toBe(cardLine('T2 · #1 · feature', WIDE_DEPTH2_WIDTH))
    expect(cardLines(tree, 'pt-1')[4]).toBe(bottomBorder(WIDE_DEPTH2_WIDTH, 'parameter-tester · running'))
    expect(cardLines(tree, 'pt-1')[1]).toBe(cardLine('T3 · #1 · table', WIDE_DEPTH2_WIDTH))
  }, paneProps(60))

  // Also test roster rebuild eligibility
  h.agents = [
    { id: 'cl-1', name: 'cl-1', description: 'implement', type: 'coding-lead', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'implement', startTime: 1, cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true },
    { id: 'gp-2', parentId: 'cl-1', description: 'S9: listed gp', type: 'general-purpose', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'S9: listed gp', startTime: 2, cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true },
  ]
  await start($)

  await eachSurface($, tree => {
    expect(cardLines(tree, 'gp-2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'general-purpose · running'))
    expect(cardLines(tree, 'gp-2')[1]).toBe(cardLine('S9: listed gp', DEPTH2_WIDTH))
    expect(findKey(tree, 'attempt-gp-2')).toBeUndefined()
  })
})

test('P2 Fresh roster rebuild puts lead and existing slices into graph so subsequent spawns track', async ($, on) => {
  const h = harness($, on)
  h.agents = [
    { id: 'lead-1', name: 'cl-1', description: 'implement', type: 'coding-lead', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'implement', startTime: 1, cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true },
    { id: 'c-1', parentId: 'lead-1', description: 'S3: parse header', type: 'coder', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'S3: parse header', startTime: 2, cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true },
  ]
  await start($)

  // Next coder spawned by the rebuilt lead must also be tracked in the graph
  await spawn($, h, 'c-2', { subagentType: 'coder', parentAgentId: 'lead-1', description: 'S4: parse body' })

  await eachSurface($, tree => {
    expect(cardLines(tree, 'c-1')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'c-1')[1]).toBe(cardLine('S3 · #1 · parse header', DEPTH2_WIDTH))
    expect(cardLines(tree, 'c-2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'c-2')[1]).toBe(cardLine('S4 · #1 · parse body', DEPTH2_WIDTH))
    expect(findKey(tree, 'attempt-c-1')).toBeDefined()
    expect(findKey(tree, 'attempt-c-2')).toBeDefined()
  })
})

test('Follow-up 1 Late TaskCreate after replacement lead starts retry syncs card attempt number and clears BLOCKED', async ($, on) => {
  const h = harness($, on)
  await start($)

  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-1"')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'a1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'a1', 'failed', 'err')
  await report($, 'cl-1', 'completed', 'BLOCKED: S3', { subagentType: 'coding-lead' })

  // Replacement lead spawns and starts retry coder BEFORE TaskCreate
  await spawn($, h, 'cl-2', { subagentType: 'coding-lead', description: 're-implement', name: 'cl-2' })
  await spawn($, h, 'a2', { subagentType: 'coder', parentAgentId: 'cl-2', description: 'S3: parse' })
  await taskCreate($, 'impl: /r | flow-viewer | coding-lead "cl-2"')

  await eachSurface($, tree => {
    const s3 = textOf(findKey(tree, 'slice-/r|flow-viewer|coding-lead|S3'))
    expect(s3).toContain('slice S3 · retried x2')
    expect(s3).not.toContain('BLOCKED')
    expect(cardLines(tree, 'a2')[4]).toBe(bottomBorder(DEPTH2_WIDTH, 'coder · running'))
    expect(cardLines(tree, 'a2')[1]).toBe(cardLine('S3 · #2 · parse', DEPTH2_WIDTH))
  })
})

test('Follow-up 2 Corrected report after resume clears stale slice mismatch flag', async ($, on) => {
  const h = harness($, on)
  await start($)

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })
  await report($, 'c-1', 'completed', 'SLICE: S2\nwrong slice', { subagentType: 'coder' })

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'card-c-1'))).toContain('slice mismatch (S3)')
    expect(findKey(tree, 'slice-main|coding-lead#1|S2')).toBeUndefined()
  }, paneProps(60))

  // Resume and report the matching slice S3
  await spawn($, h, 'c-1', {
    subagentType: 'coder',
    parentAgentId: 'cl-1',
    description: 'S3: parse',
    prompt: 'correct report',
    resume: { agentId: 'c-1' },
  })
  await report($, 'c-1', 'completed', 'SLICE: S3\ncorrected', { subagentType: 'coder' })

  await eachSurface($, tree => {
    expect(findKey(tree, 'slice-main|coding-lead#1|S2')).toBeUndefined()
    expect(findKey(tree, 'slice-main|coding-lead#1|S3')).toBeUndefined()
    const cardText = textOf(findKey(tree, 'card-c-1'))
    expect(cardText).toContain('S3 · #1 · parse')
    expect(cardText).not.toContain('slice mismatch')
  }, paneProps(60))
})

test('Task tools disabled keeps multiple leads separate and status line stays identity-only', async ($, on) => {
  const h = harness($, on)
  await start($)
  const statusesAtStart = h.statuses.slice()

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'impl 1', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: first' })
  await spawn($, h, 'cl-2', { subagentType: 'coding-lead', description: 'impl 2', name: 'cl-2' })
  await spawn($, h, 'c-2', { subagentType: 'coder', parentAgentId: 'cl-2', description: 'S1: second' })

  expect(h.statuses).toEqual(statusesAtStart)
  await eachSurface($, tree => {
    const r1 = findKey(tree, 'role-main|coding-lead#1')
    const r2 = findKey(tree, 'role-main|coding-lead#2')
    expect(r1).toBeDefined()
    expect(r2).toBeDefined()
    expect(textOf(r1)).toContain('(no slug)')
    expect(textOf(r2)).toContain('(no slug)')
    expect(textOf(r1)).toContain('disp c-1')
    expect(textOf(r1)).not.toContain('disp c-2')
    expect(textOf(r2)).toContain('disp c-2')
  })
})
