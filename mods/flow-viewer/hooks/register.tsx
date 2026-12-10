import { atom, read, update } from 'claude-code'
import type { AgentInfo, ElementTable, Hook, Register } from 'claude-code'

type Dollar = Parameters<Hook<'session.start'>>[0]

type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

type AgentCard = {
  key: string
  name: string
  status: string
  borderColor: string
}

type AgentNode = {
  id: string
  parentId?: string
  type: string
  name?: string
  label: string
  status: 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'stopped'
  message?: { dir: 'down' | 'up'; text: string }
}

type TreeView = {
  columns: number
  children: Map<string, AgentNode[]>
  status: (node: AgentNode) => AgentNode['status']
  color: (type: string) => string
}

const PANE = 'flow'
const COMMAND = 'agentflow-kenobi'
const GUTTER = 3
const NODE_CAP = 12
const SNIPPET = 120

const identity = atom({ plugin: 'flow-viewer', key: 'identity' } as const, {})
const bossWorking = atom({ plugin: 'flow-viewer', key: 'bossWorking' } as const, false)
const bossAgents = atom({ plugin: 'flow-viewer', key: 'bossAgents' } as const, [] as string[])
const agentNodes = atom({ plugin: 'flow-viewer', key: 'agentNodes' } as const, [] as AgentNode[])
const droppedIds = atom({ plugin: 'flow-viewer', key: 'droppedIds' } as const, [] as string[])
const ACTIVE_AGENT_STATUSES = new Set(['pending', 'running', 'waiting'])
const AGENT_COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])
const NO_AGENT_COLOR = 'subtle'
const FINISHED_NODE_STATUSES = new Set(['completed', 'failed', 'stopped'])
const PRINTABLE = /^[\x20-\x7e]*$/

async function optional<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch {
    return undefined
  }
}

function pathIn(directory: string, path: string): string {
  return `${directory.replace(/[\\/]+$/, '')}/${path}`
}

async function roleDirectories($: Dollar): Promise<Set<string>> {
  const [info, root, cwd, configDir] = await Promise.all([
    optional(() => $.session.info()),
    optional(() => $.session.root()),
    optional(() => $.session.cwd()),
    optional(() => $.env.get('CLAUDE_CONFIG_DIR')),
  ])
  const directories = new Set<string>()
  for (const project of [info?.configRoot, cwd, root]) {
    if (project) directories.add(pathIn(project, '.claude/agents'))
  }

  const home = configDir ? undefined : await optional(() => $.env.get('HOME'))
    || await optional(() => $.env.get('USERPROFILE'))
  if (configDir) directories.add(pathIn(configDir, 'agents'))
  if (home) directories.add(pathIn(home, '.claude/agents'))
  directories.add(pathIn($.plugin.root, '../../agents'))

  return directories
}

function roleField(frontmatter: string, field: 'name' | 'color'): string | undefined {
  const match = new RegExp(`^${field}:[ \\t]*(?:"([\\w-]+)"|'([\\w-]+)'|([\\w-]+))[ \\t]*(?:#.*)?$`, 'm').exec(frontmatter)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

async function roleColor($: Dollar, type: string, directories: Set<string>): Promise<string> {
  for (const directory of directories) {
    const source = await optional(() => $.fs.read(pathIn(directory, `${type}.md`), { length: 8192 }))
    const frontmatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source ?? '')?.[1]
    if (!frontmatter || roleField(frontmatter, 'name') !== type) continue

    const color = roleField(frontmatter, 'color')
    return color && AGENT_COLORS.has(color) ? `${color}_FOR_SUBAGENTS_ONLY` : NO_AGENT_COLOR
  }

  return NO_AGENT_COLOR
}

type RoleCache = {
  colors: Map<string, Promise<string>>
  directories: Promise<Set<string>> | undefined
}

async function roleColors($: Dollar, cache: RoleCache, types: string[]): Promise<Map<string, string>> {
  const safeTypes = [...new Set(types.filter(type => /^[\w-]{1,128}$/.test(type)))]
  if (!safeTypes.length) return new Map()

  const directories = cache.directories ??= roleDirectories($)
  return new Map(await Promise.all(safeTypes.map(async type => {
    const color = cache.colors.get(type) ?? directories.then(found => roleColor($, type, found))
    cache.colors.set(type, color)
    return [type, await color] as const
  })))
}

function displayName(name: string): string {
  return name
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b-\u200d\u2060-\u2064\ufeff]/g, '')
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim()
}

function renderAgentCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, columns: number, card: AgentCard) {
  const { key, name, status, borderColor } = card
  const inside = columns - 2
  if (inside < Math.max(7, status.length) || !/^[\x20-\x7e]+$/.test(name)) {
    return (
      <Box key={key} flexDirection="row" borderStyle="round" borderColor={borderColor}>
        <Text bold>{name}</Text>
        <Text> {status}</Text>
      </Box>
    )
  }

  const title = name.slice(0, inside - 2).trimEnd()
  const titleSpace = inside - title.length - 2
  const statusSpace = inside - status.length
  const titleLeft = Math.floor(titleSpace / 2)
  const statusLeft = Math.floor(statusSpace / 2)

  return (
    <Box key={key} mono>
      <Text>
        <Text color={borderColor}>{`╭${'─'.repeat(titleLeft)} `}</Text>
        <Text bold>{title}</Text>
        <Text color={borderColor}>{` ${'─'.repeat(titleSpace - titleLeft)}╮\n│`}</Text>
        <Text>{`${' '.repeat(statusLeft)}${status}${' '.repeat(statusSpace - statusLeft)}`}</Text>
        <Text color={borderColor}>{`│\n╰${'─'.repeat(inside)}╯`}</Text>
      </Text>
    </Box>
  )
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function snippet(source: string): string {
  for (const line of source.split('\n')) {
    const text = displayName(line)
    if (!text) continue

    const points = Array.from(text)

    return points.length > SNIPPET ? `${points.slice(0, SNIPPET - 1).join('')}…` : text
  }

  return ''
}

function nodeStatus(status: string): AgentNode['status'] {
  switch (status) {
    case 'waiting':
      return 'waiting'
    case 'idle':
      return 'idle'
    case 'completed':
      return 'completed'
    case 'failed':
      return 'failed'
    case 'killed':
      return 'stopped'
    default:
      return 'running'
  }
}

function capNodes(nodes: AgentNode[]): { nodes: AgentNode[]; dropped: string[] } {
  let kept = nodes
  const dropped: string[] = []
  while (kept.length > NODE_CAP) {
    const parents = new Set(kept.map(node => node.parentId))
    const index = kept.findIndex(node => FINISHED_NODE_STATUSES.has(node.status) && !parents.has(node.id))
    if (index < 0) break

    dropped.push(kept[index]!.id)
    kept = kept.filter((_, at) => at !== index)
  }

  return { nodes: kept, dropped }
}

async function changeNodes($: Dollar, change: (nodes: AgentNode[]) => AgentNode[]): Promise<void> {
  let dropped: string[] = []
  await update($, agentNodes, nodes => {
    const capped = capNodes(change(nodes))
    dropped = capped.dropped
    return capped.nodes
  })
  if (dropped.length) await update($, droppedIds, ids => [...new Set([...ids, ...dropped])])
}

function nodeOf(info: AgentInfo, message?: AgentNode['message']): AgentNode {
  return {
    id: info.id,
    ...(info.parentId === undefined ? {} : { parentId: info.parentId }),
    type: info.type,
    ...(info.name === undefined ? {} : { name: info.name }),
    label: info.description,
    status: nodeStatus(info.status),
    ...(message === undefined ? {} : { message }),
  }
}

function rebuildNodes(previous: AgentNode[], listed: AgentInfo[], dropped: string[]): AgentNode[] {
  const local = listed.filter(agent => agent.kind === 'local_agent')
  const byId = new Map(local.map(agent => [agent.id, agent] as const))
  const known = new Set(previous.map(node => node.id))
  const kept = previous.flatMap(node => {
    const info = byId.get(node.id)
    if (info) return [nodeOf(info, node.message)]

    return FINISHED_NODE_STATUSES.has(node.status) ? [node] : []
  })
  const added = local
    .filter(agent => !known.has(agent.id) && (!dropped.includes(agent.id) || ACTIVE_AGENT_STATUSES.has(agent.status)))
    .sort((a, b) => a.startTime - b.startTime)
    .map(agent => nodeOf(agent))

  return [...kept, ...added]
}

function fit(text: string, columns: number): string {
  return text.length <= columns ? text.padEnd(columns) : `${text.slice(0, columns - 1)}…`
}

function gutterLines(node: AgentNode, height: number, last: boolean): string {
  const marker = node.message === undefined ? '─' : node.message.dir === 'down' ? '▶' : '◀'

  return Array.from({ length: height }, (_, line) => {
    if (line === 0) return '│  '
    if (line === 1) return `${last ? '└' : '├'}${marker} `

    return last ? '   ' : '│  '
  }).join('\n')
}

function subtreeSize(node: AgentNode, children: Map<string, AgentNode[]>): number {
  return 1 + (children.get(node.id) ?? []).reduce((total, child) => total + subtreeSize(child, children), 0)
}

function renderNodeCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, node: AgentNode, width: number, status: string, borderColor: string) {
  const key = `card-${node.id}`
  const type = displayName(node.type) || 'agent'
  const title = displayName(node.name ?? '') || displayName(node.type) || 'agent'
  const label = displayName(node.label)
  const message = node.message
  const row1 = `${type} · ${status}`
  const row2 = label || '(no description)'
  const row3 = message === undefined
    ? ''
    : `${message.dir === 'down' ? '▶' : '◀'} ${message.text || (message.dir === 'down' ? '(no prompt)' : '(no text)')}`

  const drawable = width >= 11
    && [title, displayName(node.type), label, (message?.text ?? '').replace(/…$/, '')].every(text => PRINTABLE.test(text))
  if (!drawable) {
    return (
      <Box key={key} flexDirection="column" borderStyle="round" borderColor={borderColor}>
        <Text wrap="truncate-end">
          <Text bold>{title}</Text>
          {title !== type ? ` · ${type} · ${status}` : ` · ${status}`}
        </Text>
        <Text wrap="truncate-end">{row2}</Text>
        <Text wrap="truncate-end">{row3 || ' '}</Text>
      </Box>
    )
  }

  const inside = width - 2
  const cells = width - 4
  const shownTitle = title.slice(0, inside - 2).trimEnd()
  const titleSpace = inside - shownTitle.length - 2
  const titleLeft = Math.floor(titleSpace / 2)

  return (
    <Box key={key} mono>
      <Text>
        <Text color={borderColor}>{`╭${'─'.repeat(titleLeft)} `}</Text>
        <Text bold>{shownTitle}</Text>
        <Text color={borderColor}>{` ${'─'.repeat(titleSpace - titleLeft)}╮\n│ `}</Text>
        <Text>{fit(row1, cells)}</Text>
        <Text color={borderColor}>{' │\n│ '}</Text>
        <Text>{fit(row2, cells)}</Text>
        <Text color={borderColor}>{' │\n│ '}</Text>
        <Text>{fit(row3, cells)}</Text>
        <Text color={borderColor}>{` │\n╰${'─'.repeat(inside)}╯`}</Text>
      </Text>
    </Box>
  )
}

function renderBranch(elements: Pick<ElementTable, 'Box' | 'Text'>, view: TreeView, node: AgentNode, depth: number, last: boolean) {
  const { Box, Text } = elements
  const kids = view.children.get(node.id) ?? []

  return (
    <Box key={`branch-${node.id}`} flexDirection="row">
      <Box key={`gutter-${node.id}`} mono width={GUTTER} flexDirection="column">
        <Text>{gutterLines(node, 5 * subtreeSize(node, view.children), last)}</Text>
      </Box>
      <Box flexDirection="column">
        {renderNodeCard(elements, node, view.columns - GUTTER * depth, view.status(node), view.color(node.type))}
        {kids.map((kid, index) => renderBranch(elements, view, kid, depth + 1, index === kids.length - 1))}
      </Box>
    </Box>
  )
}

function agentLabel(id: Identity): string {
  return id.classicAgentType || id.infoAgentType || '(no agent)'
}

function statusText(id: Identity): string {
  const agent = agentLabel(id)
  if (id.sessionTitle) return `agent ${agent} · session ${id.sessionTitle}`

  return `agent ${agent} · session id ${(id.sessionId ?? '').slice(0, 8)}`
}

function pick(key: keyof Identity, value: string | undefined): Identity {
  return value === undefined ? {} : { [key]: value }
}

async function showStatus($: Dollar): Promise<void> {
  const id: Identity = await read($, identity)
  await $.ui.status(statusText(id))
}

const UNFINISHED_NODE_STATUSES = new Set(['running', 'waiting', 'idle'])
const ENDED_AGENT_STATUSES = new Set(['completed', 'failed', 'killed'])

function reconcileNodes(nodes: AgentNode[], listed: AgentInfo[]): AgentNode[] {
  const byId = new Map(listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const))

  return nodes.map(node => {
    if (!UNFINISHED_NODE_STATUSES.has(node.status)) return node

    const info = byId.get(node.id)
    if (info === undefined) return { ...node, status: 'stopped' }

    return ENDED_AGENT_STATUSES.has(info.status) ? { ...node, status: nodeStatus(info.status) } : node
  })
}

export const register: Register = (on, options) => {
  const requestedColumns = options.pane_columns
  const paneColumns = typeof requestedColumns === 'number' && Number.isSafeInteger(requestedColumns) && requestedColumns >= 24
    ? requestedColumns
    : 96
  const roleCache: RoleCache = { colors: new Map(), directories: undefined }

  on('session.start', async ($, e, next) => {
    roleCache.colors.clear()
    roleCache.directories = undefined
    const sessionId = await optional(() => $.session.id())
    const info = await optional(() => $.session.info())
    await update($, identity, (prev: Identity): Identity => ({
      ...(prev.sessionTitle === undefined ? {} : { sessionTitle: prev.sessionTitle }),
      ...pick('classicAgentType', prev.classicAgentType),
      ...pick('infoAgentType', info?.agentType),
      ...pick('sessionId', sessionId),
    }))
    await update($, bossWorking, (): boolean => false)
    const listed = await optional(() => $.agent.list())
    if (Array.isArray(listed)) {
      const activeChildren = listed
        .filter(agent => agent.kind === 'local_agent' && ACTIVE_AGENT_STATUSES.has(agent.status) && agent.parentId === undefined)
        .map(agent => agent.id)
      await update($, bossAgents, () => activeChildren)
      const dropped = await read($, droppedIds)
      await changeNodes($, nodes => rebuildNodes(nodes, listed, dropped))
      const revived = listed
        .filter(agent => agent.kind === 'local_agent' && dropped.includes(agent.id) && ACTIVE_AGENT_STATUSES.has(agent.status))
        .map(agent => agent.id)
      if (revived.length) await update($, droppedIds, ids => ids.filter(id => !revived.includes(id)))
    }

    await showStatus($)
    await $.command.register({
      name: COMMAND,
      description: 'Toggle the Pipeline flow pane',
    })

    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    const sessionId = await optional(() => $.session.id())
    const info = await optional(() => $.session.info())
    await update($, identity, (): Identity => ({
      ...pick('sessionTitle', e.session_title),
      ...pick('classicAgentType', e.agent_type),
      ...pick('infoAgentType', info?.agentType),
      ...pick('sessionId', sessionId),
    }))
    await showStatus($)

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await update($, bossWorking, (): boolean => true)

    const result = await next(e)
    $.ui.invalidate('ui.render')
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, bossWorking, (): boolean => false)
      const listed = await optional(() => $.agent.list())
      if (Array.isArray(listed)) {
        const activeChildren = listed
          .filter(agent => agent.kind === 'local_agent' && ACTIVE_AGENT_STATUSES.has(agent.status) && agent.parentId === undefined)
          .map(agent => agent.id)
        await update($, bossAgents, tracked => tracked.filter(id => activeChildren.includes(id)))
        await changeNodes($, nodes => reconcileNodes(nodes, listed))
      }
    }

    const result = await next(e)
    $.ui.invalidate('ui.render')
    return result
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    const { agentId } = result
    if (agentId !== undefined && e.parentAgentId === undefined && e.isTeammate === undefined && e.workflow === undefined) {
      await update($, bossAgents, tracked => (tracked.includes(agentId) ? tracked : [...tracked, agentId]))
    }

    if (typeof agentId === 'string' && e.isTeammate === undefined && e.workflow === undefined) {
      const text = snippet(str(e.prompt))
      await changeNodes($, previous => (previous.some(node => node.id === agentId)
        ? previous.map(node => (node.id === agentId
          ? { ...node, status: 'running', ...(text ? { message: { dir: 'down', text } } : {}) }
          : node))
        : [
          ...previous,
          {
            id: agentId,
            ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
            type: str(e.subagentType),
            ...(typeof e.name === 'string' ? { name: e.name } : {}),
            label: str(e.description),
            status: 'running',
            message: { dir: 'down', text },
          },
        ]))
      await update($, droppedIds, ids => (ids.includes(agentId) ? ids.filter(id => id !== agentId) : ids))
    }

    $.ui.invalidate('ui.render')
    return result
  })

  on('agent.report', async ($, e, next) => {
    if (e.parentAgentId === undefined) {
      await update($, bossAgents, tracked => tracked.filter(id => id !== e.agentId))
    }

    const result = await next(e)
    const message: AgentNode['message'] = { dir: 'up', text: snippet(str(e.text)) }
    await changeNodes($, nodes => nodes.map(node => (node.id === e.agentId ? { ...node, status: e.status, message } : node)))

    $.ui.invalidate('ui.render')
    return result
  })

  on('command.run', { command: COMMAND }, async $ => {
    const panes = await $.ui.panes()
    if (panes.some(p => p.id === PANE)) {
      await $.ui.close({ id: PANE })
    } else {
      await $.ui.open({ id: PANE, title: 'Pipeline flow', closeOnEscape: true, columns: paneColumns })
    }

    return {}
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const id: Identity = await read($, identity)
    const working: boolean = await read($, bossWorking)
    const tracked = await read($, bossAgents)
    const rootType = id.classicAgentType || id.infoAgentType || 'boss'
    const nodes = await read($, agentNodes)
    const dropped = (await read($, droppedIds)).length
    const listed = await optional(() => $.agent.list())
    const live = new Map(Array.isArray(listed) ? listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const) : [])
    const bossBusy = Array.isArray(listed)
      ? tracked.some(id => {
        const info = live.get(id)
        return info !== undefined && ACTIVE_AGENT_STATUSES.has(info.status)
      })
      : tracked.length > 0
    const ids = new Set(nodes.map(node => node.id))
    const children = new Map<string, AgentNode[]>()
    const topLevel: AgentNode[] = []
    for (const node of nodes) {
      if (node.parentId === undefined || !ids.has(node.parentId)) {
        topLevel.push(node)
        continue
      }

      children.set(node.parentId, [...(children.get(node.parentId) ?? []), node])
    }

    const colors = await roleColors($, roleCache, [rootType, ...nodes.map(node => node.type)])
    const columns = e.props.bodyColumns
    const view: TreeView = {
      columns,
      children,
      status: node => {
        const info = UNFINISHED_NODE_STATUSES.has(node.status) ? live.get(node.id) : undefined
        return info ? nodeStatus(info.status) : node.status
      },
      color: type => colors.get(type) ?? NO_AGENT_COLOR,
    }

    return (
      <Box flexDirection="column">
        {id.sessionTitle ? (
          <Box flexDirection="row">
            <Text bold>Session name</Text>
            <Text> {id.sessionTitle}</Text>
          </Box>
        ) : null}
        <Box flexDirection="row">
          <Text bold>Root agent</Text>
          <Text> {agentLabel(id)}</Text>
        </Box>
        {renderAgentCard(elements, columns, {
          key: 'root-agent',
          name: rootType === 'boss' ? 'Boss' : displayName(rootType),
          status: working || bossBusy ? 'working' : 'idle',
          borderColor: colors.get(rootType) ?? NO_AGENT_COLOR,
        })}
        <Box key="tree" flexDirection="column" overflowY="scroll">
          {topLevel.map((node, index) => renderBranch(elements, view, node, 1, index === topLevel.length - 1))}
          {dropped >= 1 ? <Text dimColor>{`… ${dropped} finished agent${dropped === 1 ? '' : 's'} not shown`}</Text> : null}
        </Box>
      </Box>
    )
  })
}
