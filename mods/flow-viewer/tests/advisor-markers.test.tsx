// Tests for flow-viewer advisor markers: an advisor call a step makes
// (`turn.step`'s `serverToolUses`) shows as a marker on the pane, classified
// from the pipeline state the mod already tracks.
//
// These tests run against the implementation in hooks/advisor.ts and
// hooks/register.tsx (the classification, the marker list and the pane lines),
// including the contract revision 5 additions: a fork is not a main dispatch, a
// later copy of an entry fills in its endedAt, the expired-card line, and the
// marker cap counts calls across loops.
// `claude plugin test <folder>` loads the plugin under test from its manifest
// (hooks/register.tsx through hooks/hooks.json), so this file imports nothing of
// the mod: every test drives the mod through the engine's own events
// (agent.spawn, agent.report, turn.step, prompt.submit, session.load,
// classic.SessionStart) and reads the drawn pane.
//
// The hooks beneath the mod stand for the engine. The new ones in this suite:
//   - turn.step is an async generator: it yields the chunks the test gives it
//     (`h.stepChunks`) and returns `h.stepResult`, whose `serverToolUses` the
//     test fills per step;
//   - prompt.submit answers the text it got;
//   - session.load answers `{ skip }`: the kit has no core beneath the plugins to
//     answer `{ id }`, so a swap that happens is raised as classic.SessionStart
//     with source 'clear' (B-113), and a swap that does not happen is the skip
//     (B-117).
//
// "Main is boss": the session.info stub answers agentType 'boss' (`h.agentType`).
//
// Reading the pane: the main loop's markers are the marker texts outside every
// role, plan, slice, attempt, card and branch node (`mainMarkers`); a role or
// attempt marker is read from that node's own text.
//
// Behaviors with an input space (the reason, the count, the no-result flag as
// separate axes) belong to parameter-tester (hooks/advisor-params.test.tsx);
// this file holds the one case each scenario names.
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, eachSurface, findKey, paneProps, start, textOf } from './harness'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000
const WIDE = paneProps(120)

const BLOCKED_LABEL = 'blocked-slice checkpoint (inferred)'
const DONE_LABEL = 'before-done checkpoint (inferred)'

function harness($: any, on: any) {
  const h = baseHarness($, on)
  h.agentType = 'boss'
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.stepCalls = [] as any[]
  h.stepChunks = [] as any[]
  h.stepResult = undefined as any
  h.stepCount = 0
  h.loadCalls = [] as any[]
  h.prompts = [] as any[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('prompt.submit', (_: any, e: any) => {
    h.prompts.push({ ...e })
    return { text: e.text }
  })
  on('session.load', (_: any, e: any) => {
    h.loadCalls.push({ ...e })
    return { skip: 'the conversation stays as it was' }
  })
  // The model's end of a step: the chunks the test set, then its result.
  on('turn.step', async function* (_: any, e: any) {
    h.stepCalls.push({ ...e })
    for (const chunk of h.stepChunks) yield chunk

    return h.stepResult
  })

  return h
}

// A test's world: the harness (main is boss), the mod started.
async function world($: any, on: any) {
  const h = harness($, on)
  await start($)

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

// Main dispatches the coding-lead and it hands back `text`.
async function leadReports($: any, h: any, text: string, agentId = 'cl-1') {
  await spawn($, h, agentId, { subagentType: 'coding-lead', description: 'implement', name: agentId })
  await report($, agentId, 'completed', text, { subagentType: 'coding-lead' })
}

const BLOCKED_REPORT = 'Summary\nBLOCKED: S3 - failed twice'
const DONE_REPORT = 'Summary\nAll slices done'

// A server tool use as the step's result lists it.
function adv(id: string, over: any = {}) {
  return { id, name: 'advisor', input: {}, startedAt: 1000, endedAt: 2000, ...over }
}

// An advisor entry the API left without its result.
function advNoResult(id: string) {
  return { id, name: 'advisor', input: {}, startedAt: 1000 }
}

function stepResult(index: number, uses?: any[]) {
  return {
    turnId: 't-1',
    index,
    answer: '',
    toolUses: [],
    ...(uses === undefined ? {} : { serverToolUses: uses }),
    stopReason: 'end_turn',
    usage: null,
  }
}

// One model request: the stream is read to its end and the result is what the
// last `next()` hands back (`done: true`): the kit's own stream has no `.result`.
// A step with no `agentId` is the main loop's.
async function step($: any, h: any, uses: any[] | undefined, agentId?: string) {
  const index = h.stepCount
  h.stepCount += 1
  h.stepResult = stepResult(index, uses)
  const stream = $.turn.step({
    turnId: 't-1',
    index,
    model: 'test-model',
    messageCount: 1,
    ...(agentId === undefined ? {} : { agentId }),
  })
  const chunks: any[] = []
  for (;;) {
    const next = await stream.next()
    if (next.done) return { chunks, result: next.value }
    chunks.push(next.value)
  }
}

// A person prompt: accepted prompt.submit from the composer, no command, no
// isMeta, no turnId.
function personPrompt($: any, text = 'next please') {
  return $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
}

// ---- Reading the drawn pane ----

const NOT_MAIN_NODE = /^(role|plan|slice|attempt|card|branch)-/

// The text of a drawn tree less every subtree whose key names a pipeline or
// card node: what is left belongs to the main loop.
function mainText(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  if (typeof node.props?.key === 'string' && NOT_MAIN_NODE.test(node.props.key)) return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(mainText).join('')
}

const MARKER = /advisor(?: x\d+)? · (?:blocked-slice checkpoint \(inferred\)|before-done checkpoint \(inferred\)|unclassified)(?: · no result)?/g

// The advisor markers the pane shows for the main loop, in order.
function mainMarkers(tree: any): string[] {
  return mainText(tree).match(MARKER) ?? []
}

// The first role node of `type` ("role-main|architect", "role-main|test-lead#2").
function roleNode(tree: any, type: string): any {
  const walk = (node: any): any => {
    if (node === null || typeof node !== 'object') return undefined
    const key = node.props?.key
    if (typeof key === 'string' && key.startsWith('role-') && key.split('|').slice(1).join('|').replace(/#\d+$/, '') === type) return node
    for (const kid of Array.isArray(node.children) ? node.children : []) {
      const hit = walk(kid)
      if (hit) return hit
    }

    return undefined
  }

  return walk(tree)
}

const marked = (node: any) => textOf(node)

// ---- Scenarios ----

test('B-73 An advisor call after a BLOCKED report is the blocked-slice checkpoint', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-74 An advisor call with all work finished is the before-done checkpoint', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S1: work' })
  await report($, 'c-1', 'completed', 'SLICE: S1\ndone')
  await report($, 'cl-1', 'completed', DONE_REPORT, { subagentType: 'coding-lead' })

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${DONE_LABEL}`])
  }, WIDE)
})

test('B-75 An advisor call inside a subagent is unclassified', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })

  await step($, h, [adv('adv-1')], 'arch-1')

  await eachSurface($, tree => {
    expect(marked(roleNode(tree, 'architect'))).toContain('advisor · unclassified')
    expect(mainMarkers(tree)).toEqual([])
  }, WIDE)
})

test('B-96 An advisor call in a lead\'s loop is unclassified even when the blocked-slice conditions hold for main', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'tl-1', { subagentType: 'test-lead', description: 'tests', name: 'tl-1' })
  await report($, 'cl-1', 'completed', BLOCKED_REPORT, { subagentType: 'coding-lead' })

  await step($, h, [adv('adv-1')], 'tl-1')

  await eachSurface($, tree => {
    expect(marked(roleNode(tree, 'test-lead'))).toContain('advisor · unclassified')
    expect(marked(roleNode(tree, 'coding-lead'))).not.toContain('advisor')
    expect(mainMarkers(tree)).toEqual([])
  }, WIDE)
})

test('B-97 An advisor call in a specialist\'s loop marks its attempt', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', description: 'S3: parse' })

  await step($, h, [adv('adv-1')], 'c-1')

  await eachSurface($, tree => {
    const slice = findKey(tree, 'slice-main|coding-lead#1|S3')
    expect(slice).toBeDefined()
    const attempt = findKey(slice, 'attempt-c-1')
    expect(attempt).toBeDefined()
    expect(marked(attempt)).toContain('advisor · unclassified')
  }, WIDE)
})

test('B-104 An advisor call in a loop with no pipeline node gets its own line', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)
  await spawn($, h, 'gp-1', { subagentType: 'general-purpose', description: 'research' })

  await step($, h, [adv('adv-gp')], 'gp-1')
  await step($, h, [adv('adv-ghost')], 'ghost')

  await eachSurface($, tree => {
    const text = textOf(tree)
    expect(text).toContain('advisor · agent general-purpose · unclassified')
    expect(text).toContain('advisor · agent ghost · unclassified')
  }, WIDE)

  // "gp-1" reports and its card expires after the finished lifetime (10 s): the
  // loop's line keeps the raw loop id, as the card's name is gone.
  await report($, 'gp-1', 'completed', 'research done', { subagentType: 'general-purpose' })
  await clock.advance(10_000)

  await eachSurface($, tree => {
    const text = textOf(tree)
    expect(findKey(tree, 'card-gp-1')).toBeUndefined()
    expect(text).toContain('advisor · agent gp-1 · unclassified')
    expect(text).not.toContain('advisor · agent general-purpose')
    expect(text).toContain('advisor · agent ghost · unclassified')
  }, WIDE)
})

test('B-98 An advisor entry without endedAt still marks, flagged as having no result', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  await step($, h, [advNoResult('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL} · no result`])
  }, WIDE)
})

test('B-99 Two advisor entries in one step make two markers', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, DONE_REPORT)

  await step($, h, [adv('adv-1'), adv('adv-2')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor x2 · ${DONE_LABEL}`])
  }, WIDE)
})

test('B-100 The same server tool use id is counted once', async ($, on) => {
  const h = await world($, on)

  await step($, h, [adv('adv-1')])
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
  }, WIDE)
})

test('B-100 row 2: the same id in two loops makes one marker in each (main and architect)', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })

  await step($, h, [adv('adv-1')])
  await step($, h, [adv('adv-1')], 'arch-1')

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
    expect(marked(roleNode(tree, 'architect'))).toContain('advisor · unclassified')
  }, WIDE)
})

test('B-145 The marker list keeps the newest 200 calls', async ($, on) => {
  const h = await world($, on)

  for (let i = 1; i <= 201; i += 1) await step($, h, [adv(`adv-${i}`)])

  // 201 calls, the list keeps the newest 200 (adv-2 to adv-201).
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor x200 · unclassified'])
  }, WIDE)

  // The count cannot tell "adv-1 added" from "adv-1 deduped" (both leave 200), so
  // the reason does: the latest call carries the reason at its own time. Main is
  // blocked now; only a call that is added takes the new reason.
  await leadReports($, h, BLOCKED_REPORT)
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor x200 · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-145 The marker cap counts calls across all loops: a ghost loop\'s call takes a slot', async ($, on) => {
  const h = await world($, on)

  for (let i = 1; i <= 200; i += 1) await step($, h, [adv(`adv-${i}`)])
  await step($, h, [adv('adv-g')], 'ghost')

  // 201 calls in two loops, the list keeps the newest 200: main's oldest is gone.
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor x199 · unclassified'])
    expect(textOf(tree)).toContain('advisor · agent ghost · unclassified')
  }, WIDE)
})

test('B-193 A fork is not a main dispatch', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // Main forks: no parentAgentId, subagentType "fork", fork true.
  await spawn($, h, 'fork-1', { subagentType: 'fork', fork: true, description: 'fork' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-193 A spawn with subagentType fork and no fork flag is not a main dispatch', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // Only the subagentType clause of the guard: no fork flag.
  await spawn($, h, 'fork-2', { subagentType: 'fork', description: 'fork' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-193 A spawn with fork true and a general-purpose subagentType is not a main dispatch', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // Only the fork clause of the guard: the type is an ordinary one.
  await spawn($, h, 'fork-3', { fork: true, subagentType: 'general-purpose', description: 'fork' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-194 An advisor call in a docs loop shows on the docs role and draws the pipeline section', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'd-1', { subagentType: 'docs', description: 'look up reference' })
  await report($, 'd-1', 'completed', 'reference text', { subagentType: 'docs' })

  // No architect, lead, plan or slice: nothing draws the pipeline section yet.
  await eachSurface($, tree => {
    expect(findKey(tree, 'pipeline')).toBeUndefined()
  }, WIDE)

  await step($, h, [adv('adv-1')], 'd-1')

  await eachSurface($, tree => {
    expect(findKey(tree, 'pipeline')).toBeDefined()
    expect(marked(roleNode(tree, 'docs'))).toContain('advisor · unclassified')
    expect(mainMarkers(tree)).toEqual([])
  }, WIDE)
})

test('B-195 A later copy of an advisor entry fills in its endedAt', async ($, on) => {
  const h = await world($, on)

  // First copy: no endedAt, classified unclassified (nothing reported yet).
  await step($, h, [advNoResult('adv-1')])
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified · no result'])
  }, WIDE)

  await leadReports($, h, BLOCKED_REPORT)

  // The later copy only fills endedAt: no reclassification, no second marker.
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
    expect(mainText(tree)).not.toContain('no result')
  }, WIDE)
})

test('B-102 The viewer never alters a step', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // Without advisor entries, and with a result that lists none at all.
  h.stepChunks = [
    { kind: 'text', index: 0, text: 'Hello ' },
    { kind: 'text', index: 0, text: 'there' },
    { kind: 'stop', stopReason: 'end_turn', usage: null },
  ]
  const plain = await step($, h, [])
  const bare = await step($, h, undefined)

  // With advisor entries (a marker is drawn for them; the step is untouched).
  const withAdvisor = await step($, h, [adv('adv-1'), advNoResult('adv-2')])
  h.stepChunks = []
  const noChunks = await step($, h, [adv('adv-3')], 'ghost')

  expect(h.stepCalls.length).toBe(4)
  for (const seen of [plain, bare, withAdvisor]) {
    expect(seen.chunks).toEqual([
      { kind: 'text', index: 0, text: 'Hello ' },
      { kind: 'text', index: 0, text: 'there' },
      { kind: 'stop', stopReason: 'end_turn', usage: null },
    ])
  }
  expect(plain.result).toEqual(stepResult(0, []))
  expect(bare.result).toEqual(stepResult(1))
  expect('serverToolUses' in bare.result).toBe(false)
  expect(withAdvisor.result).toEqual(stepResult(2, [adv('adv-1'), advNoResult('adv-2')]))
  expect(noChunks.chunks).toEqual([])
  expect(noChunks.result).toEqual(stepResult(3, [adv('adv-3')]))
})

test('B-106 A marker outlives its agent\'s card', async ($, on) => {
  const h = harness($, on)
  const clock = mock.clock(on, { now: T })
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await step($, h, [adv('adv-1')], 'arch-1')
  await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })
  await eachSurface($, tree => {
    expect(findKey(tree, 'card-arch-1')).toBeDefined()
  }, WIDE)

  // The finished lifetime runs out (10 s) and the card leaves the pane.
  await clock.advance(10_000)

  await eachSurface($, tree => {
    expect(findKey(tree, 'card-arch-1')).toBeUndefined()
    expect(marked(roleNode(tree, 'architect'))).toContain('advisor · unclassified')
  }, WIDE)
})

test('B-108 A person prompt after finished work starts a request with nothing dispatched', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })

  await personPrompt($)
  await step($, h, [adv('adv-1')])

  expect(h.prompts.length).toBe(1)
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
  }, WIDE)
})

// B-108 rows 2-4: the origin and the result beneath the mod are the two axes.
// `drop: undefined` is a result with the key present and no defined drop: the
// prompt is accepted. The row's own prompt.submit answer is the test's.
const B108_ROWS: Array<{ label: string; origin: 'bridge' | 'sdk' | 'composer'; result: (e: any) => any }> = [
  { label: 'bridge | { text }', origin: 'bridge', result: e => ({ text: e.text }) },
  { label: 'sdk | { text }', origin: 'sdk', result: e => ({ text: e.text }) },
  { label: 'composer | { text, drop: undefined }', origin: 'composer', result: e => ({ text: e.text, drop: undefined }) },
]

// The harness above registers its own prompt.submit and the kit refuses a second
// registration, so a row builds its world from the same stubs less that one.
function rowHarness($: any, on: any, answer: (e: any) => any) {
  const h = baseHarness($, on)
  h.agentType = 'boss'
  h.agents = [] as any[]
  h.spawnAnswer = { model: 'test-model', agentId: 'bg-1' } as any
  h.stepCalls = [] as any[]
  h.stepChunks = [] as any[]
  h.stepResult = undefined as any
  h.stepCount = 0
  h.prompts = [] as any[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)
    return { value: undefined }
  })
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('prompt.submit', (_: any, e: any) => {
    h.prompts.push({ ...e })
    return answer(e)
  })
  on('turn.step', async function* (_: any, e: any) {
    h.stepCalls.push({ ...e })
    for (const chunk of h.stepChunks) yield chunk

    return h.stepResult
  })

  return h
}

for (const row of B108_ROWS) {
  test(`B-108 row ${row.label}: a person prompt after finished work starts a request with nothing dispatched`, async ($, on) => {
    const h = rowHarness($, on, row.result)
    await start($)
    await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
    await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })

    await $.prompt.submit({ text: 'next please', wait: false, origin: { kind: row.origin } })
    await step($, h, [adv('adv-1')])

    expect(h.prompts.length).toBe(1)
    await eachSurface($, tree => {
      expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
    }, WIDE)
  })
}

test('B-109 A lead still running from an earlier request is unfinished, and its dispatch carries over', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })

  await personPrompt($)
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
  }, WIDE)

  await report($, 'cl-1', 'completed', DONE_REPORT, { subagentType: 'coding-lead' })
  await step($, h, [adv('adv-2')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor x2 · ${DONE_LABEL}`])
  }, WIDE)
})

test('B-110 A person prompt does not clear the blocked-slice condition', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  await personPrompt($)
  await step($, h, [adv('adv-1')])

  expect(h.prompts.length).toBe(1)
  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-113 A dispatch after a swap counts toward the before-done checkpoint', async ($, on) => {
  const h = await world($, on)

  // /clear binds a new conversation.
  h.sessionId = '9d8c7b6a-0000-4000-8000-000000000000'
  await $.classic.SessionStart({ source: 'clear' })

  await spawn($, h, 'arch-1', { subagentType: 'architect', description: 'design flow' })
  await report($, 'arch-1', 'completed', 'STATUS: DESIGN\nthe contract', { subagentType: 'architect' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${DONE_LABEL}`])
  }, WIDE)
})

test('B-114 A compaction resets nothing', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  await $.classic.SessionStart({ source: 'compact' })
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})

test('B-115 A hot reload keeps all advisor state', async ($, on) => {
  const h = await world($, on)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', description: 'implement', name: 'cl-1' })
  await step($, h, [adv('adv-cl')], 'cl-1')
  await report($, 'cl-1', 'completed', BLOCKED_REPORT, { subagentType: 'coding-lead' })

  // The module hot-reloads: session.start runs again, $.state is kept.
  await start($)
  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
    expect(marked(roleNode(tree, 'coding-lead'))).toContain('advisor · unclassified')
  }, WIDE)
})

test('B-116 A new session starts with no advisor state', async ($, on) => {
  const h = await world($, on)

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([])
    expect(textOf(tree)).not.toContain('advisor')
  }, WIDE)

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual(['advisor · unclassified'])
  }, WIDE)
})

test('B-117 A swap that does not happen resets nothing', async ($, on) => {
  const h = await world($, on)
  await leadReports($, h, BLOCKED_REPORT)

  // The session.load is answered with skip beneath the mod.
  const answered = await $.session.load({ messages: [] })
  expect(h.loadCalls.length).toBe(1)
  expect(answered).toEqual({ skip: 'the conversation stays as it was' })

  await step($, h, [adv('adv-1')])

  await eachSurface($, tree => {
    expect(mainMarkers(tree)).toEqual([`advisor · ${BLOCKED_LABEL}`])
  }, WIDE)
})
