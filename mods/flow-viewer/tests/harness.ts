// Shared test harness for the flow-viewer test files in this folder. It is not a
// test and not a hook: hooks.json lists only register.tsx, and the runner picks
// up only `*.test.tsx`. A test file imports it with an extensionless specifier
// (`from './harness'`); `./harness.ts` would make `claude plugin validate` warn
// TS5097.
//
// What the test files in this folder have in common lives here (about 30 of them
// import it): the constants, the drawn-tree readers, the engine stubs shared by
// the files that draw the pane, and the pane drawing. What differs between the
// files stays in each file: the stubs for
// ui.status (the refusal differs), the turn and agent events, fs.read and
// state.set, the agent and spawn/report helpers, and the card readers.
//
// Every export is untyped on purpose (`any`), as the test files are: the kit's
// own types would reject the doubles these tests hand it.

export const PLUGIN = 'flow-viewer'
export const COMMAND = 'agentflow-kenobi'
export const PANE_ID = 'flow'
export const PANE_TITLE = 'Pipeline flow'
export const SESSION_ID = '3f2c9a1b-0000-4000-8000-000000000000'
export const SHORT_ID = '3f2c9a1b'
export const SURFACES = ['terminal', 'desktop'] as const

// The props the engine hands the pane, at `columns` of body width.
export function paneProps(columns: number) {
  return {
    title: PANE_TITLE,
    isFocused: false,
    bodyColumns: columns,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  } as const
}

export const PANE_PROPS = paneProps(40)

// The stubs beneath the mod that each file calling baseHarness registers the same way:
// session.start, classic.SessionStart, command.register, ui.open, ui.close,
// ui.panes, session.id, session.info and session.model. `h` records what the mod called and
// holds what the test lets the engine answer. Each file adds its own fields and
// the stubs that differ (ui.status, turn and agent events, ...) on the `h` it
// gets back. The extra records (`order`, `statusesAtRegister`, `closes`, ...)
// cost a file that does not read them nothing.
export function baseHarness($: any, on: any) {
  const h: any = {
    opens: [] as any[],
    closes: [] as any[],
    statuses: [] as string[],
    registers: [] as any[],
    // The order the mod called the stubs in; ui.status is pushed by the file that
    // stubs it.
    order: [] as string[],
    statusesAtRegister: undefined as string[] | undefined,
    panes: [] as any[],
    sessionId: SESSION_ID,
    agentType: undefined as string | undefined,
    registerDeny: false,
    // `$.session.info()` rejects when set: the stub answers `{ deny }`.
    infoDeny: false,
    // What the engine answers classic.SessionStart with.
    classicAnswer: {} as any,
    // What the session answers `session.model` with; unset = the call is refused.
    mainModel: undefined as string | undefined,
  }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => h.classicAnswer)

  on('command.register', (_: any, e: any) => {
    h.order.push('command.register')
    h.registers.push({ ...e })
    h.statusesAtRegister = h.statuses.slice()
    if (h.registerDeny) return { deny: `the name "${e.name}" is taken` }

    return { value: { command: e.name } }
  })

  on('ui.open', (_: any, e: any) => {
    h.order.push('ui.open')
    h.opens.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)
    h.panes.push({
      id: e.id,
      title: e.title ?? e.id,
      isShown: true,
      isFocused: false,
      isPlaced: true,
    })

    return { value: { isPlaced: true } }
  })

  on('ui.close', (_: any, e: any) => {
    h.order.push('ui.close')
    h.closes.push({ ...e })
    h.panes = h.panes.filter((p: any) => p.id !== e.id)

    return { value: undefined }
  })

  on('ui.panes', () => ({ value: h.panes.slice() }))
  on('session.id', () => ({ value: h.sessionId }))
  on('session.info', () => {
    if (h.infoDeny) return { deny: 'session info is unavailable' }

    return {
      value: {
        transcriptPath: '',
        ...(h.agentType === undefined ? {} : { agentType: h.agentType }),
      },
    }
  })
  on('session.model', () => {
    if (h.mainModel === undefined) return { deny: 'session model is unavailable' }

    return { value: h.mainModel }
  })

  // The person runs the command.
  h.run = (presentation: any = { isFullscreen: true, columns: 120 }) =>
    $.command.run({
      command: COMMAND,
      args: '',
      origin: { kind: 'composer' },
      presentation,
    })
  // The person closes the pane with Ctrl+X then X: the engine no longer lists it.
  h.personCloses = () => {
    h.panes = h.panes.filter((p: any) => p.id !== PANE_ID)
  }
  h.lastStatus = () => h.statuses[h.statuses.length - 1]

  return h
}

export function start($: any) {
  return $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
}

// `surface` is any surface the kit knows, not only the two in SURFACES: a test of
// a surface without a Client draws the pane on `mobile`.
export function drawPane($: any, surface: string, props: any = PANE_PROPS) {
  return $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'Pane',
    requestId: PANE_ID,
    props,
  })
}

// Draws the pane on each surface and hands each drawn tree to `check`.
export async function eachSurface($: any, check: (tree: any, surface: string) => void, props: any = PANE_PROPS) {
  for (const surface of SURFACES) {
    const ui = await drawPane($, surface, props)
    const tree = await ui.drawn()
    await ui.unmount()
    check(tree, surface)
  }
}

// ---- Reading the drawn tree ----

// All text under a drawn node, in document order.
export function textOf(node: any): string {
  if (typeof node === 'string') return node
  if (node === null || typeof node !== 'object') return ''
  const kids = Array.isArray(node.children) ? node.children : []

  return kids.map(textOf).join('')
}

// The element children of a drawn node (strings and nulls left out).
export function elems(node: any): any[] {
  const kids = node && Array.isArray(node.children) ? node.children : []

  return kids.filter((k: any) => k !== null && typeof k === 'object')
}

// The first node, in document order, whose props carry `key`.
export function findKey(node: any, key: string): any {
  if (node === null || typeof node !== 'object') return undefined
  if (node.props?.key === key) return node
  for (const kid of elems(node)) {
    const hit = findKey(kid, key)
    if (hit) return hit
  }

  return undefined
}

// The text of the row that carries `label`, among a pane's row `labels`: the
// deepest drawn element showing the label, or its parent when the label stands
// alone in its own element and the parent holds no other row's label.
export function rowTextOf(labels: string[], tree: any, label: string): string {
  let hit: { node: any; parent: any } | undefined
  const walk = (node: any, parent: any) => {
    if (node === null || typeof node !== 'object') return
    if (textOf(node).includes(label)) hit = { node, parent }
    for (const kid of Array.isArray(node.children) ? node.children : []) {
      walk(kid, node)
    }
  }
  walk(tree, undefined)
  if (!hit) return ''

  const own = textOf(hit.node)
  const bare = own.trim().replace(/:$/, '').trim()
  if (bare !== label) return own

  const up = hit.parent ? textOf(hit.parent) : own
  const others = labels.filter(l => l !== label)

  return others.some(l => up.includes(l)) ? own : up
}

// "card line X": "│ " + X padded with spaces to (card width - 4) + " │".
export const cardLine = (x: string, width: number) => `│ ${x.padEnd(width - 4)} │`
