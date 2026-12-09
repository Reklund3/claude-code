import { atom, read, update } from 'claude-code'
import type { ElementTable, Hook, Register } from 'claude-code'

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

const PANE = 'flow'
const COMMAND = 'agentflow-kenobi'
const CHILD_INDENT = 3

const identity = atom({ plugin: 'flow-viewer', key: 'identity' } as const, {})
const bossWorking = atom({ plugin: 'flow-viewer', key: 'bossWorking' } as const, false)
const bossAgents = atom({ plugin: 'flow-viewer', key: 'bossAgents' } as const, [] as string[])
const ACTIVE_AGENT_STATUSES = new Set(['pending', 'running', 'waiting'])
const AGENT_COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])
const NO_AGENT_COLOR = 'subtle'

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

async function roleColors($: Dollar, types: string[]): Promise<Map<string, string>> {
  const safeTypes = [...new Set(types.filter(type => /^[\w-]{1,128}$/.test(type)))]
  if (!safeTypes.length) return new Map()

  const directories = await roleDirectories($)
  return new Map(await Promise.all(safeTypes.map(async type => [type, await roleColor($, type, directories)] as const)))
}

function displayName(name: string): string {
  return name.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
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

async function activeLocalAgents($: Dollar) {
  const agents = await optional(() => $.agent.list())
  return agents?.filter(agent => agent.kind === 'local_agent' && ACTIVE_AGENT_STATUSES.has(agent.status))
}

async function activeMainChildren($: Dollar): Promise<string[] | undefined> {
  const agents = await activeLocalAgents($)
  return agents?.filter(agent => agent.parentId === undefined).map(agent => agent.id)
}

export const register: Register = (on, options) => {
  const requestedColumns = options.pane_columns
  const paneColumns = typeof requestedColumns === 'number' && Number.isSafeInteger(requestedColumns) && requestedColumns >= 24
    ? requestedColumns
    : 48

  on('session.start', async ($, e, next) => {
    const sessionId = await $.session.id()
    const info = await $.session.info()
    await update($, identity, (prev: Identity): Identity => ({
      ...(prev.sessionTitle === undefined ? {} : { sessionTitle: prev.sessionTitle }),
      ...pick('classicAgentType', prev.classicAgentType),
      ...pick('infoAgentType', info.agentType),
      sessionId,
    }))
    await update($, bossWorking, (): boolean => false)
    const activeChildren = await activeMainChildren($)
    if (activeChildren !== undefined) await update($, bossAgents, () => activeChildren)
    await showStatus($)
    await $.command.register({
      name: COMMAND,
      description: 'Toggle the Pipeline flow pane',
    })

    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    const sessionId = await $.session.id()
    const info = await $.session.info()
    await update($, identity, (): Identity => ({
      ...pick('sessionTitle', e.session_title),
      ...pick('classicAgentType', e.agent_type),
      ...pick('infoAgentType', info.agentType),
      sessionId,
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
      const activeChildren = await activeMainChildren($)
      if (activeChildren !== undefined) {
        await update($, bossAgents, tracked => tracked.filter(id => activeChildren.includes(id)))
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

    $.ui.invalidate('ui.render')
    return result
  })

  on('agent.report', async ($, e, next) => {
    if (e.parentAgentId === undefined) {
      await update($, bossAgents, tracked => tracked.filter(id => id !== e.agentId))
    }

    const result = await next(e)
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
    const agents = await activeLocalAgents($) ?? []
    const rootAgentIds = new Set(agents.filter(agent => agent.parentId === undefined).map(agent => agent.id))
    const topLevelAgents: typeof agents = []
    const childrenByParent = new Map<string, typeof agents>()
    for (const agent of agents) {
      const parentId = agent.parentId
      if (parentId === undefined || !rootAgentIds.has(parentId)) {
        topLevelAgents.push(agent)
        continue
      }

      const children = childrenByParent.get(parentId) ?? []
      children.push(agent)
      childrenByParent.set(parentId, children)
    }

    const colors = await roleColors($, [rootType, ...agents.map(agent => agent.type)])
    const columns = e.props.bodyColumns
    const renderSubagent = (agent: (typeof agents)[number], width: number) => renderAgentCard(elements, width, {
      key: agent.id,
      name: displayName(agent.name ?? '') || displayName(agent.type),
      status: agent.status,
      borderColor: colors.get(agent.type) ?? NO_AGENT_COLOR,
    })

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
          status: working || tracked.length > 0 ? 'working' : 'idle',
          borderColor: colors.get(rootType) ?? NO_AGENT_COLOR,
        })}
        {topLevelAgents.flatMap(agent => [
          renderSubagent(agent, columns),
          ...(childrenByParent.get(agent.id) ?? []).map(child => (
            <Box key={child.id} paddingLeft={CHILD_INDENT}>
              {renderSubagent(child, columns - CHILD_INDENT)}
            </Box>
          )),
        ])}
      </Box>
    )
  })
}
