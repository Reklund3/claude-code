// Input-space tests for the shared text normalizer of the flow-viewer pane.
// Every session-text string the Flow Viewer draws passes through one shared
// function: U+2018 and U+2019 become ', U+201C and U+201D become ", U+2013 and
// U+2014 become -. A mark no longer forces a card into its bordered fallback,
// and the stored state is never changed.
//
// This file drives the mod only through the engine events and the drawn pane (no
// import of ./render-text: the function's own units live in
// render-text-units.test.tsx). Written before the function exists, so the rows
// that name a mark in a drawn string fail today by an assertion on the plain
// text (EXPECTED-RED); the guards and the boundary rows pass today (GREEN-NOW)
// and must stay green.
//
// Two strings run through every row:
//   MARKED = it’s “x” 1–2—3      (the marks written as \u escapes)
//   PLAIN  = it's "x" 1-2-3
//
// Card rows (see agent-cards-params.test.tsx): a grid card has five lines: 0 the
// top border with the title, 1 the description, 2 and 3 the message, 4 the
// bottom border, whose left group holds '<type> · <status>'. A bordered fallback
// card is a Box with borderStyle 'round' whose three truncate-end Text rows are
// '<title> · <type> · <status>', the description and the message. Each N-row
// below is one test per form: the grid card ("monospaced"), and the bordered
// card forced two ways, by a pane 12 columns wide (card width 10) and by a
// character outside the allowed set (an emoji, U+1F600, or Ω) in another field.
//
// At 60 columns a top-level card is 58 wide and a depth-2 card 56 wide (the
// gutter is LANE columns per level).
//
// Row labels: every table row is its own test, named `<label> [<form>]`, so a
// failing row names itself in the runner's output.
import { expect, mock, test } from 'claude-code/testing'
import {
  SHORT_ID,
  baseHarness,
  cardLine,
  drawPane,
  eachSurface as eachSurfaceWith,
  elems,
  findKey,
  paneProps,
  start,
  textOf,
} from './harness'
import { LANE } from '../hooks/packetRoutes'

const PROVIDER = { plugin: 'engine', tier: 'core' }
const T = 1_000_000

const MARKED = 'it’s “x” 1–2—3'
const PLAIN = `it's "x" 1-2-3`
const RAW_MARK = /[‘’“”–—]/
const DASH = '—'

const MONO_COLUMNS = 60
// A top-level card in a pane this wide is 10 columns, the widest that falls back to the bordered form.
const NARROW_COLUMNS = 10 + LANE
const TOP = MONO_COLUMNS - LANE
const CHILD = MONO_COLUMNS - 2 * LANE

// The hooks beneath the mod: the shared stubs from hooks/harness.ts and this
// file's own. `h` records what the mod called and holds what the test lets the
// engine answer.
function harness($: any, on: any, agentType?: string) {
  const h = baseHarness($, on)
  if (agentType !== undefined) h.agentType = agentType
  h.spawnAnswer = { model: 'test-model' } as any
  h.taskCounter = 0
  h.stepCount = 0
  h.stepResult = undefined as any
  // Every value the mod writes to its own state, in order.
  h.writes = [] as { key: string; value: any }[]

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('agent.list', () => ({ value: [] }))
  on('agent.spawn', () => h.spawnAnswer)
  on('agent.report', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('turn.step', async function* () {
    return h.stepResult
  })
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'TaskCreate') {
      h.taskCounter += 1

      return {
        ref: h.taskCounter,
        text: `Created task #${h.taskCounter}`,
        result: { task: { id: String(h.taskCounter), subject: e.subject, description: e.description ?? '' } },
      }
    }

    return { ref: 0, text: 'ok', result: {} }
  })
  on('state.set', (_: any, e: any, next: any) => {
    h.writes.push({ key: e.key, value: e.value })

    return next(e)
  })

  return h
}

// The main loop (or the parent in `args`) spawns `agentId`; the engine answers it.
function spawn($: any, h: any, agentId: string, args: any = {}) {
  h.spawnAnswer = { model: 'test-model', agentId }

  return $.agent.spawn({ prompt: 'go', description: 'work', subagentType: 'architect', ...args })
}

function report($: any, agentId: string, status: 'completed' | 'failed' | 'stopped', text: string, subagentType = 'architect') {
  return $.agent.report({ agentId, subagentType, provider: PROVIDER, status, text })
}

function taskCreate($: any, subject: string) {
  return $.tool.call({ tool: 'TaskCreate', subject, description: 'track run' } as any)
}

// ---- Reading the drawn tree ----

const kids = elems

// Every element under `node` whose props.key starts with `prefix`, in document order.
function keyedWith(node: any, prefix: string): any[] {
  const out: any[] = []
  const walk = (n: any) => {
    if (n === null || typeof n !== 'object') return
    if (typeof n.props?.key === 'string' && n.props.key.startsWith(prefix)) out.push(n)
    for (const kid of kids(n)) walk(kid)
  }
  walk(node)

  return out
}

// The lines of the card keyed `card-<id>`; five marker lines when none is drawn.
function cardLines(tree: any, id: string): string[] {
  const card = findKey(tree, `card-${id}`)

  return card ? textOf(card).split('\n') : Array(5).fill(`<no card-${id} drawn>`)
}

// The rows of the gutter keyed `gutter-<id>`; none when it is not drawn.
function gutterRows(tree: any, id: string): string[] {
  const gutter = findKey(tree, `gutter-${id}`)

  return gutter ? textOf(gutter).split('\n') : []
}

// The text rows of a bordered fallback card.
function fallbackRows(card: any): string[] {
  return kids(card)
    .filter(k => k.type === 'Text' && k.props?.wrap === 'truncate-end')
    .map(textOf)
}

// The top border of a grid card `width` wide: the title centred, an odd leftover
// putting the extra dash on the right.
function topBorder(width: number, name: string): string {
  const title = name.slice(0, width - 6).trimEnd()
  const dashes = width - 4 - title.length
  const left = Math.floor(dashes / 2)

  return `╭${'─'.repeat(left)} ${title} ${'─'.repeat(dashes - left)}╮`
}

// The bottom border of a card `width` wide whose right group is empty.
const leftBorder = (width: number, left: string) => `╰─ ${left} ${'─'.repeat(width - 2 - left.length - 3)}╯`

// Draws the pane at `columns` on each surface and hands each tree to `check`.
const eachSurface = ($: any, check: (tree: any, surface: string) => void, columns = MONO_COLUMNS) =>
  eachSurfaceWith($, check, paneProps(columns))

const WIDE = 120

// The bordered form: a round Box with the three text rows, and a 5-row gutter.
function expectBordered(tree: any, id: string, rows: string[]) {
  const card = findKey(tree, `card-${id}`)
  expect(fallbackRows(card)).toEqual(rows)
  expect(card?.props?.borderStyle).toBe('round')
  expect(gutterRows(tree, id)).toHaveLength(5)
}

// The grid form: the card line `at` is `line`, no border Box, a 5-row gutter.
function expectGrid(tree: any, id: string, at: number, line: string) {
  expect(cardLines(tree, id)[at] ?? `<card has ${cardLines(tree, id).length} lines>`).toBe(line)
  expect(findKey(tree, `card-${id}`)?.props?.borderStyle).toBeUndefined()
  expect(gutterRows(tree, id)).toHaveLength(5)
}

// ---- N1 to N7: the subagent card (renderNodeCard) ----

type Site = {
  label: string
  id: string
  width: number
  // The spawn arguments that put a character outside the allowed set (U+1F600) in a field other than the site.
  force: Record<string, string>
  // Draws the card; `extra` overrides its spawn arguments.
  draw: ($: any, h: any, extra: Record<string, string>) => Promise<unknown>
  // The card line that shows the site on the grid, and what it shows.
  at: number
  line: string
  // The three bordered rows; `forced` when the `é` field is set.
  rows: (forced: boolean) => string[]
}

// A coding-lead "cl-1" and its specialist "c-1".
async function underLead($: any, h: any, args: any) {
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', ...args })
}

const FORCE_NAME = { name: 'Zo\u{1F600}' }
const FORCE_DESCRIPTION = { description: 'Caf\u{1F600}' }

const SITES: Site[] = [
  {
    label: 'N1 name',
    id: 'a-1',
    width: TOP,
    force: FORCE_DESCRIPTION,
    draw: ($, h, x) => spawn($, h, 'a-1', { subagentType: 'architect', name: MARKED, ...x }),
    at: 0,
    line: topBorder(TOP, PLAIN),
    rows: forced => [`${PLAIN} · architect · running`, forced ? 'Caf\u{1F600}' : 'work', '▶ go'],
  },
  {
    label: 'N2 type',
    id: 'a-1',
    width: TOP,
    force: FORCE_DESCRIPTION,
    draw: ($, h, x) => spawn($, h, 'a-1', { subagentType: MARKED, name: 'scout', ...x }),
    at: 4,
    line: leftBorder(TOP, `${PLAIN} · running`),
    rows: forced => [`scout · ${PLAIN} · running`, forced ? 'Caf\u{1F600}' : 'work', '▶ go'],
  },
  {
    label: 'N3 description',
    id: 'a-1',
    width: TOP,
    force: FORCE_NAME,
    draw: ($, h, x) => spawn($, h, 'a-1', { subagentType: 'architect', description: MARKED, ...x }),
    at: 1,
    line: cardLine(PLAIN, TOP),
    rows: forced => [forced ? 'Zo\u{1F600} · architect · running' : 'architect · running', PLAIN, '▶ go'],
  },
  {
    label: 'N4 slice ID',
    id: 'c-1',
    width: CHILD,
    force: FORCE_NAME,
    draw: ($, h, x) => underLead($, h, { description: 'S3’: parse header', ...x }),
    at: 1,
    line: cardLine(`S3' · #1 · parse header`, CHILD),
    rows: forced => [forced ? 'Zo\u{1F600} · coder · #1 · running' : 'coder · #1 · running', `S3' · parse header`, '▶ go'],
  },
  {
    label: 'N5 assignment',
    id: 'c-1',
    width: CHILD,
    force: FORCE_NAME,
    draw: ($, h, x) => underLead($, h, { description: `S3: ${MARKED}`, ...x }),
    at: 1,
    line: cardLine(`S3 · #1 · ${PLAIN}`, CHILD),
    rows: forced => [forced ? 'Zo\u{1F600} · coder · #1 · running' : 'coder · #1 · running', `S3 · ${PLAIN}`, '▶ go'],
  },
  {
    // The mismatch tag names the dispatched slice (S3 + a mark) when the report's
    // SLICE line names another (T2); the SLICE line also carries MARKED.
    label: 'N6 mismatch tag',
    id: 'c-1',
    width: CHILD,
    force: FORCE_NAME,
    draw: async ($, h, x) => {
      await underLead($, h, { description: 'S3’: parse header', ...x })

      return report($, 'c-1', 'completed', `SLICE: T2 (${MARKED})`, 'coder')
    },
    at: 1,
    line: cardLine(`T2 · #1 · slice mismatch (S3') · parse header`, CHILD),
    rows: forced => [
      forced ? 'Zo\u{1F600} · coder · #1 · completed' : 'coder · #1 · completed',
      `T2 · slice mismatch (S3') · parse header`,
      `◀ SLICE: T2 (${PLAIN})`,
    ],
  },
  {
    label: 'N7 status',
    id: 'a-1',
    width: TOP,
    force: FORCE_NAME,
    draw: async ($, h, x) => {
      await spawn($, h, 'a-1', { subagentType: 'architect', ...x })

      return report($, 'a-1', 'completed', `STATUS: DESIGN ${DASH} ok\nbody`)
    },
    at: 4,
    line: leftBorder(TOP, 'architect · STATUS: DESIGN - ok'),
    rows: forced => [
      forced ? 'Zo\u{1F600} · architect · STATUS: DESIGN - ok' : 'architect · STATUS: DESIGN - ok',
      'work',
      '◀ STATUS: DESIGN - ok',
    ],
  },
]

for (const site of SITES) {
  test(`${site.label} [monospaced form]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await site.draw($, h, {})

    await eachSurface($, tree => expectGrid(tree, site.id, site.at, site.line), MONO_COLUMNS)
  })

  test(`${site.label} [bordered form, pane ${NARROW_COLUMNS} columns]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await site.draw($, h, {})

    await eachSurface($, tree => expectBordered(tree, site.id, site.rows(false)), NARROW_COLUMNS)
  })

  test(`${site.label} [bordered form, a character outside the allowed set in another field]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await site.draw($, h, site.force)

    await eachSurface($, tree => expectBordered(tree, site.id, site.rows(true)), MONO_COLUMNS)
  })
}

// ---- N8: the message, a prompt (down) and a report (up), on a depth-2 child ----
// The message preview is already normalized today, so these rows pass today.
const MESSAGE_ROWS = [
  {
    label: 'N8 prompt',
    arrow: '▶',
    status: 'running',
    draw: async ($: any, h: any, x: any) => {
      await spawn($, h, 'a-1', { subagentType: 'architect' })

      return spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'a-1', prompt: MARKED, ...x })
    },
  },
  {
    label: 'N8 report',
    arrow: '◀',
    status: 'completed',
    draw: async ($: any, h: any, x: any) => {
      await spawn($, h, 'a-1', { subagentType: 'architect' })
      await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'a-1', ...x })

      return report($, 'c-1', 'completed', MARKED, 'coder')
    },
  },
] as const

for (const row of MESSAGE_ROWS) {
  const rows = (forced: boolean) => [forced ? `Zo\u{1F600} · coder · ${row.status}` : `coder · ${row.status}`, 'work', `${row.arrow} ${PLAIN}`]

  test(`${row.label} [monospaced form]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await row.draw($, h, {})

    await eachSurface($, tree => expectGrid(tree, 'c-1', 2, cardLine(`${row.arrow} ${PLAIN}`, CHILD)), MONO_COLUMNS)
  })

  test(`${row.label} [bordered form, pane ${NARROW_COLUMNS} columns]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await row.draw($, h, {})

    await eachSurface($, tree => expectBordered(tree, 'c-1', rows(false)), NARROW_COLUMNS)
  })

  test(`${row.label} [bordered form, a character outside the allowed set in another field]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await row.draw($, h, FORCE_NAME)

    await eachSurface($, tree => expectBordered(tree, 'c-1', rows(true)), MONO_COLUMNS)
  })
}

// ---- N8 boundaries: what still forces, or avoids, the bordered form ----

test('N8 boundary: card width 11 stays monospaced [pane 13 columns]', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', name: PLAIN })

  await eachSurface($, tree => {
    const lines = cardLines(tree, 'a-1')
    expect(lines[0]).toBe(topBorder(11, PLAIN))
    expect(lines.map(line => line.length)).toEqual([11, 11, 11, 11, 11])
    expect(findKey(tree, 'card-a-1')?.props?.borderStyle).toBeUndefined()
    expect(gutterRows(tree, 'a-1')).toHaveLength(5)
  }, 11 + LANE)
})

test('N8 boundary: card width 10 falls back to bordered [pane 12 columns]', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', name: PLAIN })

  await eachSurface($, tree => expectBordered(tree, 'a-1', [`${PLAIN} · architect · running`, 'work', '▶ go']), 10 + LANE)
})

test('N8 boundary: a prompt over 120 characters with a dash keeps its … marker', async ($, on) => {
  const h = harness($, on)
  await start($)
  // 10 x, the dash, 130 x: the preview is cut to 119 characters and '…'.
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: `${'x'.repeat(10)}${DASH}${'x'.repeat(130)}` })

  await eachSurface($, tree => {
    expect(cardLines(tree, 'a-1')[2]).toBe(cardLine(`▶ ${'x'.repeat(10)}-${'x'.repeat(108)}…`, 200 - LANE))
    expect(findKey(tree, 'card-a-1')?.props?.borderStyle).toBeUndefined()
  }, 200)
})

const STILL_BORDERED_ROWS = [
  { label: 'emoji', description: '\u{1F600}' },
  { label: 'CJK', description: '日本語' },
] as const

for (const row of STILL_BORDERED_ROWS) {
  test(`N8 boundary: ${row.label} still forces the bordered form`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, 'a-1', { subagentType: 'architect', description: row.description })

    await eachSurface($, tree => expectBordered(tree, 'a-1', ['architect · running', row.description, '▶ go']))
  })
}

// ---- B1, B2, B4: the Boss card (renderAgentCard) ----
// The Boss card's name and agent type are the same string (the session's agent
// type), so B1 and B2 share one fixture: B1 reads the top border and the
// bordered title, B2 the bottom border. The bordered form has no type of its own.

const bossOf = (tree: any) => findKey(tree, 'root-agent')
const bossLines = (tree: any): string[] => (bossOf(tree) ? textOf(bossOf(tree)).split('\n') : ['<no root-agent drawn>'])

// The columns at which a Boss card of status 'idle' no longer fits the grid.
const BOSS_NARROW = 8

test('B1 name [monospaced form]', async ($, on) => {
  harness($, on, MARKED)
  await start($)

  await eachSurface($, tree => {
    expect(bossLines(tree)[0]).toBe(topBorder(MONO_COLUMNS, PLAIN))
    expect(bossOf(tree)?.props?.borderStyle).toBeUndefined()
  })
})

test(`B1 name [bordered form, pane ${BOSS_NARROW} columns]`, async ($, on) => {
  harness($, on, MARKED)
  await start($)

  await eachSurface($, tree => {
    expect(textOf(bossOf(tree))).toBe(`${PLAIN} idle`)
    expect(bossOf(tree)?.props?.borderStyle).toBe('round')
  }, BOSS_NARROW)
})

test('B2 agent type [monospaced form]', async ($, on) => {
  harness($, on, MARKED)
  await start($)

  await eachSurface($, tree => {
    const lines = bossLines(tree)
    expect(lines[lines.length - 1]).toBe(leftBorder(MONO_COLUMNS, `${PLAIN} · idle`))
    expect(bossOf(tree)?.props?.borderStyle).toBeUndefined()
  })
})

// A top-level agent's report is the Boss card's message.
async function topLevelReport($: any, h: any) {
  await spawn($, h, 'a-1', { subagentType: 'general-purpose' })

  return report($, 'a-1', 'completed', MARKED, 'general-purpose')
}

test('B4 delivered report [monospaced form]', async ($, on) => {
  const h = harness($, on)
  await start($)
  await topLevelReport($, h)

  await eachSurface($, tree => {
    expect(bossLines(tree)[1]).toBe(cardLine(PLAIN, MONO_COLUMNS))
    expect(bossOf(tree)?.props?.borderStyle).toBeUndefined()
  })
})

test(`B4 delivered report [bordered form, pane ${BOSS_NARROW} columns]`, async ($, on) => {
  const h = harness($, on)
  await start($)
  await topLevelReport($, h)

  await eachSurface($, tree => {
    expect(textOf(bossOf(tree))).toBe(`Boss idle · ${PLAIN}`)
    expect(bossOf(tree)?.props?.borderStyle).toBe('round')
  }, BOSS_NARROW)
})

test('B4 delivered report [bordered form, a character outside the allowed set in another field]', async ($, on) => {
  const h = harness($, on, 'RésuméΩ')
  await start($)
  await topLevelReport($, h)

  await eachSurface($, tree => {
    expect(textOf(bossOf(tree))).toBe(`RésuméΩ idle · ${PLAIN}`)
    expect(bossOf(tree)?.props?.borderStyle).toBe('round')
  })
})

// ---- P1 to P7: the pane rows outside the cards ----

test('P1 session title', async ($, on) => {
  harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', session_title: MARKED })

  await eachSurface($, tree => expect(textOf(tree)).toContain(`Session name ${PLAIN}`), WIDE)
})

test('P2 lead name', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: MARKED, description: 'implement' })

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-main|coding-lead#1'))).toBe(`  coding-lead "${PLAIN}" (no slug) · running`)
  }, WIDE)
})

test('P2 architect status', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect' })
  // A role that handed back a passing status is hidden once completed: the report is
  // 'failed' so the role line stays drawn.
  await report($, 'arch-1', 'failed', `STATUS: DESIGN ${DASH} ok\nbody`)

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-main|architect'))).toBe('  architect · STATUS: DESIGN - ok')
  }, WIDE)
})

test('P3 unmatched BLOCKED line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  await report($, 'cl-1', 'completed', `Summary\nBLOCKED: S9${'–'}x`, 'coding-lead')

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'role-main|coding-lead#1'))).toContain('    BLOCKED (unmatched): S9-x')
  }, WIDE)
})

test('P4 slice line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await underLead($, h, { description: 'S3’: parse' })

  await eachSurface($, tree => {
    expect(keyedWith(tree, 'slice-').map(textOf)[0]).toContain(`    slice S3' · running`)
  }, WIDE)
})

test('P5 attempt line', async ($, on) => {
  const h = harness($, on)
  await start($)
  await underLead($, h, { name: MARKED, description: 'S3’: parse' })
  // The failed attempt stays listed; its SLICE line names another slice, so the
  // dispatched one (S3 + a mark) becomes the mismatch tag.
  await report($, 'c-1', 'failed', 'SLICE: T2', 'coder')

  await eachSurface($, tree => {
    expect(textOf(findKey(tree, 'attempt-c-1'))).toContain(`#1 coder "${PLAIN}" disp c-1 · failed · slice mismatch (S3')`)
  }, WIDE)
})

test('P6 plan header', async ($, on) => {
  const h = harness($, on)
  await start($)
  await taskCreate($, `impl: /r’ | slug${DASH}x | coding-lead "cl-1"`)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })

  await eachSurface($, tree => {
    expect(keyedWith(tree, 'plan-').map(textOf)[0]).toContain(`plan /r'|slug-x`)
  }, WIDE)
})

test('P7 advisor loop line', async ($, on) => {
  const h = harness($, on, 'boss')
  await start($)
  await spawn($, h, 'gp-1', { subagentType: 'general-purpose', name: MARKED })
  h.stepResult = {
    turnId: 't-1',
    index: 0,
    answer: '',
    toolUses: [],
    serverToolUses: [{ id: 'adv-1', name: 'advisor', input: {}, startedAt: 1000, endedAt: 2000 }],
    stopReason: 'end_turn',
    usage: null,
  }
  const stream = $.turn.step({ turnId: 't-1', index: 0, model: 'test-model', messageCount: 1, agentId: 'gp-1' })
  for (;;) {
    if ((await stream.next()).done) break
  }

  await eachSurface($, tree => {
    expect(textOf(tree)).toContain(`advisor · agent ${PLAIN} · unclassified`)
  }, WIDE)
})

// ---- S-1: the status line ----
const STATUS_ROWS = [
  {
    label: 'agent type',
    event: { source: 'startup', agent_type: MARKED },
    status: `agent ${PLAIN} · session id ${SHORT_ID}`,
  },
  {
    label: 'session title',
    event: { source: 'startup', agent_type: 'boss', session_title: MARKED },
    status: `agent boss · session ${PLAIN}`,
  },
] as const

for (const row of STATUS_ROWS) {
  test(`S-1 status line [${row.label}]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await $.classic.SessionStart(row.event)

    expect(h.lastStatus()).toBe(row.status)
  })
}

// ---- Side effect: a card that is no longer bordered shows its worktree suffix ----

function worktreeHarness($: any, on: any) {
  const h = baseHarness($, on)
  mock.clock(on, { now: T })
  h.sessionCwd = '/repo/app'
  h.sessionBranch = 'feat/session-branch'
  h.agents = [] as any[]

  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.usage', () => ({ deny: 'usage unavailable' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: h.sessionCwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', () => ({ deny: 'no' }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('classic.CwdChanged', () => ({}))
  on('vcs.list', async () => [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ])
  on('vcs.detect', async (_: any, e: any) =>
    e.path.startsWith('/repo-wt')
      ? { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: 'feat/wt-slice', defaultBranch: null, remote: null }
      : { vcs: 'git', root: '/repo', mainRoot: null, revision: null, branch: h.sessionBranch, defaultBranch: 'main', remote: null })

  return h
}

test('A verified worktree card named with a mark and forced bordered by an emoji shows its wt suffix', async ($, on) => {
  const h = worktreeHarness($, on)
  h.agents = [
    {
      id: 'wt-1',
      name: 'Bob’s',
      description: '\u{1F600}',
      type: 'coder',
      status: 'running',
      kind: 'local_agent',
      taskStatus: 'running',
      label: '\u{1F600}',
      startTime: T,
      cwd: '/repo-wt/src',
      tokenCount: 0,
      tokenSamples: [],
      hasRow: true,
    },
  ]
  await start($)

  const ui = await drawPane($, 'terminal', paneProps(78))
  const card = findKey(await ui.drawn(), 'card-wt-1')
  await ui.unmount()

  expect(textOf(elems(card)[0])).toBe(`Bob's · coder · running · wt:feat/wt-slice`)
  expect(card?.props?.borderStyle).toBe('round')
})

test('A Boss card whose agent type contains a mark shows its branch suffix', async ($, on) => {
  const h = worktreeHarness($, on)
  h.agentType = MARKED
  await start($)

  const ui = await drawPane($, 'terminal', paneProps(MONO_COLUMNS))
  const boss = findKey(await ui.drawn(), 'root-agent')
  await ui.unmount()

  expect(textOf(boss).split('\n')[0]).toContain(` ${PLAIN} · feat/session-branch `)
  expect(boss?.props?.borderStyle).toBeUndefined()
})

// ---- Guards: the stored state and the engine's answers keep the raw text ----
// These pass before the change and must stay green after it.

const NORMALIZED_PARTS = [PLAIN, `it's "x"`, 'STATUS: DESIGN - ok', `S3'`]

test('Guard: every value the mod writes to its state keeps the raw marks', async ($, on) => {
  const h = harness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: MARKED })
  await taskCreate($, `impl: /r | slug | coding-lead "cl-1"`)
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', name: MARKED, description: `S3’: ${MARKED}`, prompt: MARKED })
  await report($, 'c-1', 'failed', `SLICE: T2 (${MARKED})`, 'coder')
  await spawn($, h, 'arch-1', { subagentType: 'architect', name: MARKED })
  await report($, 'arch-1', 'completed', `STATUS: DESIGN ${DASH} ok\nbody`)
  await spawn($, h, 'gp-1', { subagentType: 'general-purpose' })
  await report($, 'gp-1', 'completed', MARKED, 'general-purpose')

  // Draw the pane once: drawing must not write either.
  const before = h.writes.length
  await eachSurface($, () => {}, WIDE)
  expect(h.writes.length).toBe(before)

  const stored = (key: string) => h.writes.filter((w: any) => w.key === key).map((w: any) => JSON.stringify(w.value))
  const last = (key: string) => stored(key)[stored(key).length - 1] ?? `<no ${key} write>`

  // The last write of each key holds the raw marks of this fixture.
  expect(last('identity')).toContain(MARKED)
  expect(last('agentNodes')).toContain(MARKED)
  expect(last('agentNodes')).toContain('S3’')
  expect(last('agentNodes')).toContain(`STATUS: DESIGN ${DASH} ok`)
  expect(last('pipeline')).toContain(MARKED)
  expect(last('pipeline')).toContain('S3’')
  expect(last('pipeline')).toContain(`STATUS: DESIGN ${DASH} ok`)
  expect(last('rootMessage')).toContain(MARKED)

  // No write of any of the four keys holds a normalized string.
  for (const key of ['identity', 'agentNodes', 'pipeline', 'rootMessage']) {
    for (const value of stored(key)) {
      for (const part of NORMALIZED_PARTS) {
        expect(`${key} write holds "${part}": ${value.includes(JSON.stringify(part).slice(1, -1))}`).toBe(`${key} write holds "${part}": false`)
      }
    }
  }
})

test('Guard: agent.report returns its text unchanged', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'arch-1', { subagentType: 'architect' })

  const text = `STATUS: DESIGN ${DASH} ok\n${MARKED}\nBLOCKED: S9–x`
  const delivered = await report($, 'arch-1', 'completed', text)

  expect(delivered).toEqual({ text })
  expect(RAW_MARK.test(delivered.text)).toBe(true)
})

// What the ASCII-only fixture below drew before the change (the plain text of the
// Boss card, the lead, the coder, the architect and the pipeline roles at 60
// columns), pinned so the change cannot alter it.
const ASCII_DRAWN = {
  boss: [
    '╭────────────────────────── Boss ──────────────────────────╮',
    '│ STATUS: DESIGN - ok                                      │',
    '╰─ boss · idle ────────────────────────────────────────────╯',
  ],
  lead: [
    '╭───────────────────────── cl-1 ─────────────────────────╮',
    '│ implement                                              │',
    '│ ▶ go                                                   │',
    '│                                                        │',
    '╰─ coding-lead · running ────────────────────────────────╯',
  ],
  coder: [
    '╭─────────────────── it\'s "x" 1-2-3 ───────────────────╮',
    '│ S3 · #1 · it\'s "x" 1-2-3                             │',
    '│ ▶ it\'s "x" 1-2-3                                     │',
    '│                                                      │',
    '╰─ coder · running ────────────────────────────────────╯',
  ],
  architect: [
    '╭──────────────────────── scout ─────────────────────────╮',
    '│ it\'s "x" 1-2-3                                         │',
    '│ ◀ STATUS: DESIGN - ok                                  │',
    '│                                                        │',
    '╰─ architect · STATUS: DESIGN - ok ──────────────────────╯',
  ],
  roles: [
    '  coding-lead "cl-1" (no slug) · running    slice S3 · running      #1 coder "it\'s "x" 1-2-3" disp c-1 · running',
    '  architect "scout" · STATUS: DESIGN - ok',
  ],
}

test('Guard: an ASCII-only fixture draws what it drew before the change', async ($, on) => {
  const h = harness($, on, 'boss')
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: PLAIN })
  await spawn($, h, 'cl-1', { subagentType: 'coding-lead', name: 'cl-1', description: 'implement' })
  await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'cl-1', name: PLAIN, description: `S3: ${PLAIN}`, prompt: PLAIN })
  await spawn($, h, 'arch-1', { subagentType: 'architect', name: 'scout', description: PLAIN })
  await report($, 'arch-1', 'failed', 'STATUS: DESIGN - ok\nbody', 'architect')

  expect(h.lastStatus()).toBe(`agent boss · session ${PLAIN}`)
  await eachSurface($, tree => {
    expect(textOf(tree).startsWith(`Session name ${PLAIN}`)).toBe(true)
    expect({
      boss: bossLines(tree),
      lead: cardLines(tree, 'cl-1'),
      coder: cardLines(tree, 'c-1'),
      architect: cardLines(tree, 'arch-1'),
      roles: keyedWith(tree, 'role-').map(textOf),
    }).toEqual(ASCII_DRAWN)
  }, MONO_COLUMNS)
})

// ---- Accented Latin letters: drawn as written on the monospaced card ----
// The allowed set after folding is ASCII 0x20-0x7E, the Latin-1 letters (U+00C0-D6,
// D8-F6, F8-FF), U+0100-024F and U+1E00-1EFF, precomposed only. Rows named
// `[accented, monospaced form]` are EXPECTED-RED until the card draws those letters;
// the bordered rows further down stay bordered and pass today (GREEN-NOW).

const ACCENTED = 'Søren Łódź Straße mæl Résumé Tiếng Việt'

type AccentedSite = {
  label: string
  id: string
  // Draws the card.
  draw: ($: any, h: any) => Promise<unknown>
  at: number
  line: string
}

const ACCENTED_SITES: AccentedSite[] = [
  {
    label: 'N1 name',
    id: 'a-1',
    draw: ($, h) => spawn($, h, 'a-1', { subagentType: 'architect', name: ACCENTED }),
    at: 0,
    line: topBorder(TOP, ACCENTED),
  },
  {
    label: 'N2 type',
    id: 'a-1',
    draw: ($, h) => spawn($, h, 'a-1', { subagentType: 'Łódź', name: 'scout' }),
    at: 4,
    line: leftBorder(TOP, 'Łódź · running'),
  },
  {
    label: 'N3 description',
    id: 'a-1',
    draw: ($, h) => spawn($, h, 'a-1', { subagentType: 'architect', description: ACCENTED }),
    at: 1,
    line: cardLine(ACCENTED, TOP),
  },
  {
    label: 'N4 slice ID',
    id: 'c-1',
    draw: ($, h) => underLead($, h, { description: 'Ś3: parse header' }),
    at: 1,
    line: cardLine('Ś3 · #1 · parse header', CHILD),
  },
  {
    label: 'N5 assignment',
    id: 'c-1',
    draw: ($, h) => underLead($, h, { description: 'S3: Łódź' }),
    at: 1,
    line: cardLine('S3 · #1 · Łódź', CHILD),
  },
  {
    label: 'N6 mismatch tag',
    id: 'c-1',
    draw: async ($, h) => {
      await underLead($, h, { description: 'Ś3: parse header' })

      return report($, 'c-1', 'completed', 'SLICE: T2 (x)', 'coder')
    },
    at: 1,
    line: cardLine('T2 · #1 · slice mismatch (Ś3) · parse header', CHILD),
  },
  {
    label: 'N7 status',
    id: 'a-1',
    draw: async ($, h) => {
      await spawn($, h, 'a-1', { subagentType: 'architect' })

      return report($, 'a-1', 'completed', 'STATUS: DESIGN Łódź\nbody')
    },
    at: 4,
    line: leftBorder(TOP, 'architect · STATUS: DESIGN Łódź'),
  },
  {
    label: 'N8 prompt',
    id: 'c-1',
    draw: async ($, h) => {
      await spawn($, h, 'a-1', { subagentType: 'architect' })

      return spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'a-1', prompt: ACCENTED })
    },
    at: 2,
    line: cardLine(`▶ ${ACCENTED}`, CHILD),
  },
  {
    label: 'N8 report',
    id: 'c-1',
    draw: async ($, h) => {
      await spawn($, h, 'a-1', { subagentType: 'architect' })
      await spawn($, h, 'c-1', { subagentType: 'coder', parentAgentId: 'a-1' })

      return report($, 'c-1', 'completed', ACCENTED, 'coder')
    },
    at: 2,
    line: cardLine(`◀ ${ACCENTED}`, CHILD),
  },
]

for (const site of ACCENTED_SITES) {
  test(`${site.label} [accented, monospaced form]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await site.draw($, h)

    // expectGrid asserts the line, no borderStyle and a 5-row gutter.
    await eachSurface($, tree => expectGrid(tree, site.id, site.at, site.line), MONO_COLUMNS)
  })
}

// One accented word per test, as the description of a top-level card.
const SINGLE_LETTER_ROWS = ['Straße', 'Søren', 'mæl', 'Łódź', 'Résumé', 'Tiếng Việt'] as const

for (const text of SINGLE_LETTER_ROWS) {
  test(`single-letter row ${text} [accented, monospaced form]`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, 'a-1', { subagentType: 'architect', description: text })

    await eachSurface($, tree => expectGrid(tree, 'a-1', 1, cardLine(text, TOP)), MONO_COLUMNS)
  })
}

// The 120-character message preview limit counts accented letters as one each.
test('N8 boundary: a 130-letter accented prompt keeps its … marker [accented, monospaced form]', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'é'.repeat(130) })

  await eachSurface($, tree => expectGrid(tree, 'a-1', 2, cardLine(`▶ ${'é'.repeat(119)}…`, 200 - LANE)), 200)
})

test('N8 boundary: a 120-letter accented prompt has no … marker [accented, monospaced form]', async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', prompt: 'é'.repeat(120) })

  await eachSurface($, tree => expectGrid(tree, 'a-1', 2, cardLine(`▶ ${'é'.repeat(120)}`, 200 - LANE)), 200)
})

// The Boss card: its name and agent type are the same string.
test('B1 B2 Boss agent type Résumé [accented, monospaced form]', async ($, on) => {
  harness($, on, 'Résumé')
  await start($)

  await eachSurface($, tree => {
    const lines = bossLines(tree)
    expect(lines[0]).toBe(topBorder(MONO_COLUMNS, 'Résumé'))
    expect(lines[lines.length - 1]).toBe(leftBorder(MONO_COLUMNS, 'Résumé · idle'))
    expect(bossOf(tree)?.props?.borderStyle).toBeUndefined()
  }, MONO_COLUMNS)
})

test('B1 Boss agent type 日本 stays bordered [pane 60 columns]', async ($, on) => {
  harness($, on, '日本')
  await start($)

  await eachSurface($, tree => {
    expect(textOf(bossOf(tree))).toBe('日本 idle')
    expect(bossOf(tree)?.props?.borderStyle).toBe('round')
  }, MONO_COLUMNS)
})

// ---- Accented letters on the worktree and branch suffixes ----

test('A verified worktree card named Łukasz is monospaced and shows its wt branch [accented, monospaced form]', async ($, on) => {
  const h = worktreeHarness($, on)
  h.agents = [
    {
      id: 'wt-1',
      name: 'Łukasz',
      description: 'work',
      type: 'coder',
      status: 'running',
      kind: 'local_agent',
      taskStatus: 'running',
      label: 'work',
      startTime: T,
      cwd: '/repo-wt/src',
      tokenCount: 0,
      tokenSamples: [],
      hasRow: true,
    },
  ]
  await start($)

  const ui = await drawPane($, 'terminal', paneProps(78))
  const card = findKey(await ui.drawn(), 'card-wt-1')
  await ui.unmount()

  expect(textOf(card).split('\n')[0]).toContain('Łukasz · feat/wt-slice')
  expect(card?.props?.borderStyle).toBeUndefined()
})

test('A Boss card whose agent type is Łukasz shows its branch suffix [accented, monospaced form]', async ($, on) => {
  const h = worktreeHarness($, on)
  h.agentType = 'Łukasz'
  await start($)

  const ui = await drawPane($, 'terminal', paneProps(MONO_COLUMNS))
  const boss = findKey(await ui.drawn(), 'root-agent')
  await ui.unmount()

  expect(textOf(boss).split('\n')[0]).toContain(' Łukasz · feat/session-branch ')
  expect(boss?.props?.borderStyle).toBeUndefined()
})

// ---- Characters outside the allowed set stay bordered and are drawn as written (GREEN-NOW) ----

const OUTSIDE_SET_ROWS = [
  // R, e + U+0301, s, u, m, e + U+0301: combining marks are not precomposed.
  { label: 'decomposed Résumé (combining marks)', description: 'Résumé' },
  { label: '2×3 (U+00D7)', description: '2×3' },
  { label: '6÷2 (U+00F7)', description: '6÷2' },
  { label: 'Ωmega (Greek)', description: 'Ωmega' },
] as const

for (const row of OUTSIDE_SET_ROWS) {
  test(`accented boundary: ${row.label} stays bordered and is drawn as written`, async ($, on) => {
    const h = harness($, on)
    await start($)
    await spawn($, h, 'a-1', { subagentType: 'architect', description: row.description })

    await eachSurface($, tree => expectBordered(tree, 'a-1', ['architect · running', row.description, '▶ go']))
  })
}

test(`accented text in a narrow pane is bordered and shown as written [pane ${NARROW_COLUMNS} columns]`, async ($, on) => {
  const h = harness($, on)
  await start($)
  await spawn($, h, 'a-1', { subagentType: 'architect', description: ACCENTED })

  await eachSurface($, tree => expectBordered(tree, 'a-1', ['architect · running', ACCENTED, '▶ go']), NARROW_COLUMNS)
})
