// Pre-implementation tests for H3, report order in the flow-viewer pane: B-231
// (a report that arrives before its spawn is kept), B-232 (the advisor keeps an
// early BLOCKED report), B-233 (an early report does not leave the agent open),
// B-234 (an early report from an untracked agent), B-235 (a spawn does not reopen
// an agent the listing settled) and B-236 (the early-report buffer is bounded and
// cleared), plus one characterization test, CHAR-1, that pins what the pane does
// today for a plain spawn of an id that a listing reconcile already put in the
// graph. The B-23x tests are written before the fix exists and are expected to
// fail until it lands.
//
// The harness, spawn and report helpers copy the idiom of
// hooks/advisor-params.test.tsx and hooks/hide-completed-params.test.tsx; this
// file imports only `register`-driven behavior through ./harness. A report is
// driven before its spawn by calling `report` before `spawn`. The card readers
// follow hooks/slice-tracking.test.tsx: a card's rows are 0 top border, 1
// description, 2 and 3 the message (`◀ <first line>` when the latest message is
// an upward report), 4 bottom border `╰─ <type> · <status> ──╯`.
//
// Row labels: every outline row is its own test, named `B-nnn row <n>: <row>`.
import { expect, test } from 'claude-code/testing'
import { baseHarness, eachSurface, elems, findKey, start, textOf } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const MAIN_TURN = 'main-turn'

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model' } as any
  h.serverToolUses = undefined as any
  h.stepIndex = 0

  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('turn.step', async function* (_: any, e: any) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null,
      ...(h.serverToolUses === undefined ? {} : { serverToolUses: h.serverToolUses }),
    }
  })

  return h
}

// ---- Driving the engine ----

const ADVISOR = [{ id: 'srv-1', name: 'advisor', input: {}, startedAt: 1, endedAt: 2 }]

// One main-loop model request that calls the advisor. The result is the
// generator's return value, so the stream is read with a manual loop.
async function advisorStep($: any, h: any) {
  h.serverToolUses = ADVISOR
  const stream = $.turn.step({ turnId: MAIN_TURN, index: h.stepIndex++, model: 'test-model', messageCount: 1 })
  let it: any
  while (!(it = await stream.next()).done) {}

  return it.value
}

function spawn($: any, h: any, agentId: string, over: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...over })
}

function report($: any, agentId: string, subagentType: string, status: string, text: string, over: any = {}) {
  return $.agent.report({ agentId, subagentType, provider: PROVIDER, status, text, ...over })
}

const mainEnd = ($: any) =>
  $.turn.complete({ answer: 'a', durationMs: 5, isAborted: false, turnId: MAIN_TURN, reason: 'answer' })

function agentInfo(id: string, over: any = {}) {
  return {
    id,
    description: 'work',
    type: 'coder',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'work',
    startTime: 1,
    cwd: '/',
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...over,
  }
}

const listedLead = (status: string) =>
  agentInfo('cl-1', { name: 'cl-1', type: 'coding-lead', description: 'implement', label: 'implement', status, startTime: 1 })

// ---- Reading the pane ----

const show = (surface: string, what: string, value: unknown) => `(${surface}) ${what} = ${JSON.stringify(value)}`

// A card's rows, or a one-line marker when the card is not drawn.
function cardLines(tree: any, id: string): string[] {
  const card = findKey(tree, `card-${id}`)

  return card === undefined ? [`(no card-${id})`] : textOf(card).split('\n')
}

// The bottom border of a card carries `<type> · <status>` at the left.
const bottomOf = (tree: any, id: string): string => {
  const border = cardLines(tree, id)[4] ?? '(no row 4)'
  const m = border.match(/^╰─ (.*?) ─*╯$/)

  return m === null ? border : m[1]!.replace(/ ─+$/, '')
}

// The message rows (2 and 3) of a card, without the card's side borders.
const messageOf = (tree: any, id: string): string =>
  cardLines(tree, id).slice(2, 4).map(line => line.replace(/^│ /, '').replace(/ │$/, '').trim()).join(' ').trim()

const descriptionOf = (tree: any, id: string): string =>
  (cardLines(tree, id)[1] ?? '(no row 1)').replace(/^│ /, '').replace(/ │$/, '').trim()

// Every key under a node.
function keysIn(node: any, out: string[] = []): string[] {
  if (node === null || typeof node !== 'object') return out
  if (typeof node.props?.key === 'string') out.push(node.props.key)
  for (const kid of elems(node)) keysIn(kid, out)

  return out
}

const roleKeysIn = (tree: any): string[] => keysIn(tree).filter(key => key.startsWith('role-'))

// The first Text of a role or slice node, without its leading spaces.
const lineOf = (node: any): string => (node === undefined ? '(no node)' : textOf(elems(node)[0]).replace(/^ +/, ''))

const MARKER = /advisor(?: x\d+)? · (?:blocked-slice checkpoint \(inferred\)|before-done checkpoint \(inferred\)|unclassified)/g
const markersIn = (tree: any): string[] => [...new Set(textOf(tree).match(MARKER) ?? [])]

// The agent's card reads `<type> · <status>` on its bottom border, on each surface.
async function expectBottom($: any, id: string, left: string, when: string) {
  await eachSurface($, (tree, surface) => {
    expect(show(surface, `${when}: ${id} bottom border`, bottomOf(tree, id))).toBe(show(surface, `${when}: ${id} bottom border`, left))
  })
}

// ---- B-231 ----
// Scenario Outline: a report that arrives before its spawn is kept
type B231Row = {
  agent: string
  type: string
  text: string
  parent?: string
  setup?: ($: any, h: any) => Promise<void>
  description: string
  name?: string
  paneRow: (tree: any) => string
  paneWant: string
  paneKind: 'role contains' | 'role line' | 'no node'
  first: string
}

const B231_ROWS: B231Row[] = [
  {
    agent: 'cl-1',
    type: 'coding-lead',
    text: 'BLOCKED: S9',
    description: 'implement',
    name: 'cl-1',
    paneRow: tree => textOf(findKey(tree, 'role-main|coding-lead#1')),
    paneWant: 'BLOCKED (unmatched): S9',
    paneKind: 'role contains',
    first: 'BLOCKED: S9',
  },
  {
    agent: 'tl-1',
    type: 'test-lead',
    text: 'TEST-STATUS: GAPS',
    description: 'verify',
    name: 'tl-1',
    paneRow: tree => lineOf(findKey(tree, 'role-main|test-lead#1')),
    paneWant: 'test-lead "tl-1" (no slug) · TEST-STATUS: GAPS',
    paneKind: 'role line',
    first: 'TEST-STATUS: GAPS',
  },
  {
    agent: 'c-1',
    type: 'coder',
    text: 'SLICE: S1',
    parent: 'cl-1',
    setup: async ($, h) => {
      await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
    },
    description: 'S1: x',
    // A slice whose attempts have all completed is hidden (sliceShown,
    // hooks/pipeline.ts:826-831, B-160/B-161). If the early report were lost, the
    // late spawn would draw "slice S1 · running", so the absent node proves the
    // buffered report was applied.
    paneRow: tree => (findKey(tree, 'slice-main|coding-lead#1|S1') === undefined ? 'absent' : 'present'),
    paneWant: 'absent',
    paneKind: 'no node',
    first: 'SLICE: S1',
  },
]

B231_ROWS.forEach((row, at) => {
  const under = row.parent === undefined ? '' : ` under the running "${row.parent}" on "${row.description}"`
  test(`B-231 row ${at + 1}: main is boss, ${row.type} "${row.agent}"${under} reports "${row.text}" then its spawn is recorded -> ${row.paneKind === 'no node' ? 'the pane has no node "slice-main|coding-lead#1|S1" and ' : `the pane shows "${row.paneWant}" and `}the card reads "${row.type} · completed" with "◀ ${row.text}"`, async ($, on) => {
    const h = harness($, on)
    h.agentType = 'boss'
    await start($)
    await row.setup?.($, h)

    await report($, row.agent, row.type, 'completed', row.text, row.parent === undefined ? {} : { parentAgentId: row.parent })
    await spawn($, h, row.agent, {
      subagentType: row.type,
      description: row.description,
      ...(row.name === undefined ? {} : { name: row.name }),
      ...(row.parent === undefined ? {} : { parentAgentId: row.parent }),
    })

    await eachSurface($, (tree, surface) => {
      expect(show(surface, `${row.agent} bottom border`, bottomOf(tree, row.agent))).toBe(show(surface, `${row.agent} bottom border`, `${row.type} · completed`))
      expect(show(surface, `${row.agent} message`, messageOf(tree, row.agent))).toBe(show(surface, `${row.agent} message`, `◀ ${row.first}`))
      const seen = row.paneRow(tree)
      if (row.paneKind === 'role contains') {
        expect(show(surface, 'pane role rows', seen.includes(row.paneWant))).toBe(show(surface, 'pane role rows', true))
      } else if (row.paneKind === 'role line') {
        expect(show(surface, 'pane row', seen)).toBe(show(surface, 'pane row', row.paneWant))
      } else {
        expect(show(surface, 'node slice-main|coding-lead#1|S1', seen)).toBe(show(surface, 'node slice-main|coding-lead#1|S1', row.paneWant))
      }
    })
  })
})

// ---- B-232 ----
// Given B-231 row 1, when main calls the advisor, the main marker reads
// "blocked-slice checkpoint (inferred)".
test('B-232: main is boss, "cl-1" reported "BLOCKED: S9" before its spawn, main calls the advisor -> the main marker reads "blocked-slice checkpoint (inferred)"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await expectBottom($, 'cl-1', 'coding-lead · completed', 'before the advisor call')

  await advisorStep($, h)

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'advisor markers', markersIn(tree))).toBe(show(surface, 'advisor markers', ['advisor · blocked-slice checkpoint (inferred)']))
  }, { title: 'Pipeline flow', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} })
})

// ---- B-233 ----
test('B-233: main is boss, "cl-1" reported "Summary" before its spawn and nothing else ran, main calls the advisor -> the main marker reads "before-done checkpoint (inferred)"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await report($, 'cl-1', 'coding-lead', 'completed', 'Summary')
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await expectBottom($, 'cl-1', 'coding-lead · completed', 'before the advisor call')

  await advisorStep($, h)

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'advisor markers', markersIn(tree))).toBe(show(surface, 'advisor markers', ['advisor · before-done checkpoint (inferred)']))
  }, { title: 'Pipeline flow', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} })
})

// ---- B-234 ----
test('B-234: general-purpose "g-1" reports "done" before its spawn -> the card "g-1" shows completed with the spawn\'s description, and the pane has no row for it', async ($, on) => {
  const h = harness($, on)
  await start($)
  await report($, 'g-1', 'general-purpose', 'completed', 'done')
  await spawn($, h, 'g-1', { subagentType: 'general-purpose', description: 'research it' })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'g-1 bottom border', bottomOf(tree, 'g-1'))).toBe(show(surface, 'g-1 bottom border', 'general-purpose · completed'))
    expect(show(surface, 'g-1 description', descriptionOf(tree, 'g-1'))).toBe(show(surface, 'g-1 description', 'research it'))
    expect(show(surface, 'role nodes in the pane', roleKeysIn(tree))).toBe(show(surface, 'role nodes in the pane', []))
  })
})

// ---- B-235 ----
// Given the listing named "cl-1" as running, a session start rebuilt it, and
// "cl-1" reported "BLOCKED: S3".
test('B-235: the listing named "cl-1" running, a session start rebuilt it, "cl-1" reported "BLOCKED: S3", its spawn is recorded -> one role for cl-1 and the card reads "coding-lead · completed"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  h.agents = [listedLead('running')]
  await start($)
  await expectBottom($, 'cl-1', 'coding-lead · running', 'after the session start')
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S3')
  await expectBottom($, 'cl-1', 'coding-lead · completed', 'after the report, before the spawn')

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'cl-1 bottom border', bottomOf(tree, 'cl-1'))).toBe(show(surface, 'cl-1 bottom border', 'coding-lead · completed'))
    expect(show(surface, 'role nodes in the pane', roleKeysIn(tree))).toBe(show(surface, 'role nodes in the pane', ['role-main|coding-lead#1']))
  })
})

// ---- B-236 ----
// Scenario Outline: the buffer is bounded and cleared
test('B-236 row 1: 17 early reports, then the spawn of the first one -> that agent reads running, because its report was evicted', async ($, on) => {
  const h = harness($, on)
  await start($)
  const ids = Array.from({ length: 17 }, (_, i) => `e-${i + 1}`)
  for (const id of ids) await report($, id, 'architect', 'completed', `done ${id}`)

  // The reports of the other 16 were kept; the spawn of e-17 and e-2 read completed.
  await spawn($, h, 'e-17', { description: 'work 17' })
  await spawn($, h, 'e-2', { description: 'work 2' })
  await expectBottom($, 'e-17', 'architect · completed', 'the last report is kept')
  await expectBottom($, 'e-2', 'architect · completed', 'the second report is kept')

  await spawn($, h, 'e-1', { description: 'work 1' })

  await expectBottom($, 'e-1', 'architect · running', 'the first report was evicted')
})

test('B-236 row 2: an early report, then a main turn completes whose listing does not name the agent, then its spawn -> the agent reads running', async ($, on) => {
  const h = harness($, on)
  await start($)

  // Control: before any main turn completes, an early report is kept.
  await report($, 'ctl-1', 'architect', 'completed', 'done ctl')
  await spawn($, h, 'ctl-1', { description: 'control' })
  await expectBottom($, 'ctl-1', 'architect · completed', 'the control report is kept')

  await report($, 'x-1', 'architect', 'completed', 'done x')
  h.agents = []
  await mainEnd($)
  await spawn($, h, 'x-1', { description: 'work' })

  await expectBottom($, 'x-1', 'architect · running', 'the buffer was cleared by the main turn')
})

// ---- CHAR-1 ----
// A plain (non-resume) spawn of an id that a listing reconcile already put in the
// graph. This test began as the characterization of HEAD (a duplicate role
// `role-main|coding-lead#2`); with the H3 fix it now pins B-235: one role only.
test('CHAR-1: the listing names "cl-1" running, a session start rebuilt it, a plain spawn of "cl-1" is recorded -> the pane draws one role for cl-1 (B-235)', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  h.agents = [listedLead('running')]
  await start($)
  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'role nodes after the session start', roleKeysIn(tree))).toBe(show(surface, 'role nodes after the session start', ['role-main|coding-lead#1']))
  })

  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })

  await eachSurface($, (tree, surface) => {
    // Pins B-235: the spawn does not add a second role for cl-1.
    expect(show(surface, 'role nodes', roleKeysIn(tree))).toBe(show(surface, 'role nodes', ['role-main|coding-lead#1']))
    expect(show(surface, 'node role-main|coding-lead#2 present', findKey(tree, 'role-main|coding-lead#2') !== undefined)).toBe(
      show(surface, 'node role-main|coding-lead#2 present', false),
    )
    expect(show(surface, 'role lines', roleKeysIn(tree).map(key => lineOf(findKey(tree, key))))).toBe(
      show(surface, 'role lines', ['coding-lead "cl-1" (no slug) · running']),
    )
    expect(show(surface, 'cl-1 bottom border', bottomOf(tree, 'cl-1'))).toBe(show(surface, 'cl-1 bottom border', 'coding-lead · running'))
  })
})

// ---- B-256 ----
// A slice's coder reports before its lead's spawn is recorded.
test('B-256 row 1: main is boss, coder "c-1" under the not-yet-recorded "cl-1" reports "SLICE: S1", then cl-1\'s spawn, then c-1\'s spawn on "S1: x" -> the pane has no node "slice-main|coding-lead#1|S1" and the card reads "coder · completed" with "◀ SLICE: S1"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await report($, 'c-1', 'coder', 'completed', 'SLICE: S1', { parentAgentId: 'cl-1' })
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', description: 'S1: x', parentAgentId: 'cl-1' })

  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'node slice-main|coding-lead#1|S1', findKey(tree, 'slice-main|coding-lead#1|S1') === undefined ? 'absent' : 'present')).toBe(
      show(surface, 'node slice-main|coding-lead#1|S1', 'absent'),
    )
    expect(show(surface, 'c-1 bottom border', bottomOf(tree, 'c-1'))).toBe(show(surface, 'c-1 bottom border', 'coder · completed'))
    expect(show(surface, 'c-1 message', messageOf(tree, 'c-1'))).toBe(show(surface, 'c-1 message', '◀ SLICE: S1'))
  })
})

// ---- B-258 ----
// Scenario Outline: the advisor marker after a blocked report and a later spawn
const PANE_20 = { title: 'Pipeline flow', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} }
const LEAD = { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' }

async function expectMarkers($: any, want: string) {
  await eachSurface($, (tree, surface) => {
    expect(show(surface, 'advisor markers', markersIn(tree))).toBe(show(surface, 'advisor markers', [want]))
  }, PANE_20)
}

test('B-258 row 1: main is boss, "cl-1" reported "BLOCKED: S9", main spawned architect "a-1", then a duplicate plain spawn of "cl-1", main calls the advisor -> the main marker reads "unclassified"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await spawn($, h, 'cl-1', LEAD)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'a-1', { subagentType: 'architect', description: 'design' })
  await spawn($, h, 'cl-1', LEAD)

  await advisorStep($, h)

  await expectMarkers($, 'advisor · unclassified')
})

test('B-258 row 2: main is boss, "cl-1" reported "BLOCKED: S9" before its spawn, main spawned "a-1", then cl-1\'s spawn is recorded, main calls the advisor -> the main marker reads "unclassified"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'a-1', { subagentType: 'architect', description: 'design' })
  await spawn($, h, 'cl-1', LEAD)

  await advisorStep($, h)

  await expectMarkers($, 'advisor · unclassified')
})

test('B-258 row 3: main is boss, "cl-1" spawned and reported "BLOCKED: S9", then a duplicate plain spawn of "cl-1" with nothing dispatched between, main calls the advisor -> the main marker reads "blocked-slice checkpoint (inferred)"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await spawn($, h, 'cl-1', LEAD)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'cl-1', LEAD)

  await advisorStep($, h)

  await expectMarkers($, 'advisor · blocked-slice checkpoint (inferred)')
})

test('B-258 row 4: main is boss, "cl-1" reported "BLOCKED: S9", main spawned "a-1", resumed "cl-1", and cl-1 reported "BLOCKED: S9" again, main calls the advisor -> the main marker reads "blocked-slice checkpoint (inferred)"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await spawn($, h, 'cl-1', LEAD)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'a-1', { subagentType: 'architect', description: 'design' })
  await spawn($, h, 'cl-1', { ...LEAD, resume: { agentId: 'cl-1' } })
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')

  await advisorStep($, h)

  await expectMarkers($, 'advisor · blocked-slice checkpoint (inferred)')
})

test('B-258 row 5: main is boss, "cl-1" reported "BLOCKED: S9", main spawned "a-1", cl-1\'s resumed run reported "BLOCKED: S9" before the resume is recorded, then the resume is recorded -> the main marker reads "blocked-slice checkpoint (inferred)" and cl-1 reads "coding-lead · completed"', async ($, on) => {
  const h = harness($, on)
  h.agentType = 'boss'
  await start($)
  await spawn($, h, 'cl-1', LEAD)
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'a-1', { subagentType: 'architect', description: 'design' })
  await report($, 'cl-1', 'coding-lead', 'completed', 'BLOCKED: S9')
  await spawn($, h, 'cl-1', { ...LEAD, resume: { agentId: 'cl-1' } })
  await expectBottom($, 'cl-1', 'coding-lead · completed', 'after the resume is recorded')

  await advisorStep($, h)

  await expectMarkers($, 'advisor · blocked-slice checkpoint (inferred)')
})
