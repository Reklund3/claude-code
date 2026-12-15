import { atom, read, update } from 'claude-code'
import type { AgentInfo, Elements, ElementTable, Hook, Register, RenderSurface } from 'claude-code'
import type { AdvisorMarker, AgentMessage, AgentNode, EffortValue, PipelineGraph, SliceRecord } from '../types'
import {
  addMarkers,
  advisorColor,
  advisorUses,
  allFinished,
  classifyAdvisor,
  emptyAdvisor,
  ensureAdvisor,
  isPersonPrompt,
  markerText,
  recordLeadReport,
  recordMainSpawn,
  resetConversation,
  restampLeadReport,
  startRequest,
  swapBound,
} from './advisor'
import { renderCard } from './agent-card'
import type { CardView, EffortView } from './agent-card'
import { parseEffort } from './effort'
import { modelName } from './model'
import { normalizeRenderText } from './render-text'
import { ARROW, CARD_ROWS, LANE, PAD, createRouteCache, isPulseFault, nodeTree, overlayClock, packetOverlays, packetRoutes, subtreeSize } from './packetRoutes'
import type { PacketRoute, PacketTransit } from './packetRoutes'
import { boundDropped, expireFinished, expiryDimmed, finishedLifetime, stampFinished } from './expiry'
import { createUsage } from './usage'
import { createWorktree } from './worktree'
import type { WorktreeInfo } from './worktree'
import {
  ACTIVE_STATUSES,
  attemptShown,
  emptyGraph,
  ensureGraph,
  findRoleByAgentId,
  hasPipelineData,
  isLeadType,
  mapListedStatus,
  planShown,
  pruneGraph,
  reconcileGraphWithList,
  recordAgentReport,
  recordAgentSpawn,
  recordTaskCreate,
  roleShown,
  rolesSliceAnswers,
  sanitizeText,
  sliceShown,
  sliceStatus,
  specialistMetaFromList,
  syncNodeAttempt,
} from './pipeline'
import type { NodeSpawnMeta, ReportPipelineOutcome } from './pipeline'

export { syncNodeAttempt }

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
  agentType?: string
  status: string
  borderColor: string
  message?: AgentMessage
  arrivalColor?: string
  effort?: EffortView
  model?: string
  branch?: string
}

type TreeView = {
  columns: number
  children: Map<string, AgentNode[]>
  status: (node: AgentNode) => string
  color: (type: string) => string
  overlays: Map<string, PacketTransit[]>
  flash: Map<string, string>
  dimmed: (node: AgentNode) => boolean
  effort: (node: AgentNode) => EffortView
  model: (node: AgentNode) => string | undefined
  worktree: (node: AgentNode) => WorktreeInfo | undefined
}

type BranchElements = Pick<ElementTable, 'Box' | 'Text'> & Partial<Pick<Elements['terminal'], 'Client'>>

const PANE = 'flow'
const COMMAND = 'agentflow-kenobi'
const SNIPPET = 120
const ARRIVAL_FLASH_MS = 550

const identity = atom({ plugin: 'flow-viewer', key: 'identity' } as const, {})
const bossWorking = atom({ plugin: 'flow-viewer', key: 'bossWorking' } as const, false)
const bossAgents = atom({ plugin: 'flow-viewer', key: 'bossAgents' } as const, [] as string[])
const agentNodes = atom({ plugin: 'flow-viewer', key: 'agentNodes' } as const, [] as AgentNode[])
const droppedIds = atom({ plugin: 'flow-viewer', key: 'droppedIds' } as const, [] as string[])
const rootMessage = atom({ plugin: 'flow-viewer', key: 'rootMessage' } as const, null)
const pipeline = atom({ plugin: 'flow-viewer', key: 'pipeline' } as const, emptyGraph())
const advisor = atom({ plugin: 'flow-viewer', key: 'advisor' } as const, emptyAdvisor())
const mainEffort = atom({ plugin: 'flow-viewer', key: 'mainEffort' } as const, {})
const BUSY_AGENT_STATUSES = new Set(['pending', 'running', 'waiting'])
const AGENT_COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])
const NO_AGENT_COLOR = 'subtle'
const FINISHED_NODE_STATUSES = new Set(['completed', 'failed', 'stopped'])

async function resetAdvisorConversation($: Pick<Dollar, 'state' | 'ui'>): Promise<void> {
  await update($, advisor, s => resetConversation(ensureAdvisor(s)))
  $.ui.invalidate('ui.render')
}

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

export function bundledAgentDirectory(root: unknown): string | undefined {
  if (typeof root !== 'string') return undefined
  const segments = root.replace(/[\\/]+$/, '').split(/[\\/]+/)
  if (segments.length < 3) return undefined
  if (segments[segments.length - 2] !== 'mods' || segments[segments.length - 1] !== 'flow-viewer') return undefined
  return pathIn(root, '../../agents')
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
  const bundled = bundledAgentDirectory($.plugin.root)
  if (bundled !== undefined) directories.add(bundled)

  return directories
}

function roleField(frontmatter: string, field: 'name' | 'color' | 'effort'): string | undefined {
  const match = new RegExp(`^${field}:[ \\t]*(?:"([\\w-]+)"|'([\\w-]+)'|([\\w-]+))[ \\t]*(?:#.*)?$`, 'm').exec(frontmatter)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

type RoleRecord = { color: string; effort?: EffortValue }

async function roleRecord($: Dollar, type: string, directories: Set<string>): Promise<RoleRecord> {
  for (const directory of directories) {
    const source = await optional(() => $.fs.read(pathIn(directory, `${type}.md`), { length: 8192 }))
    const frontmatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source ?? '')?.[1]
    if (!frontmatter || roleField(frontmatter, 'name') !== type) continue

    const color = roleField(frontmatter, 'color')
    const effort = parseEffort(roleField(frontmatter, 'effort'))
    return {
      color: color && AGENT_COLORS.has(color) ? `${color}_FOR_SUBAGENTS_ONLY` : NO_AGENT_COLOR,
      ...(effort === undefined ? {} : { effort }),
    }
  }

  return { color: NO_AGENT_COLOR }
}

type RoleCache = {
  roles: Map<string, Promise<RoleRecord>>
  directories: Promise<Set<string>> | undefined
}

function roleEntry($: Dollar, cache: RoleCache, type: string): Promise<RoleRecord> {
  const directories = cache.directories ??= roleDirectories($)
  const role = cache.roles.get(type) ?? directories.then(found => roleRecord($, type, found))
  cache.roles.set(type, role)
  return role
}

async function roleEffort($: Dollar, cache: RoleCache, type: string): Promise<EffortValue | undefined> {
  if (!/^[\w-]{1,128}$/.test(type)) return undefined

  return (await roleEntry($, cache, type)).effort
}

async function roleColors($: Dollar, cache: RoleCache, types: string[]): Promise<Map<string, string>> {
  const safeTypes = [...new Set(types.filter(type => /^[\w-]{1,128}$/.test(type)))]
  if (!safeTypes.length) return new Map()

  return new Map(await Promise.all(safeTypes.map(async type => [type, (await roleEntry($, cache, type)).color] as const)))
}

function bossCardView(columns: number, card: AgentCard): CardView {
  const { key, borderColor, message, arrivalColor, effort = {} } = card
  const name = normalizeRenderText(card.name)
  const status = normalizeRenderText(card.status)
  const agentType = card.agentType === undefined ? undefined : normalizeRenderText(card.agentType)
  const messageText = message === undefined ? undefined : normalizeRenderText(message.text)

  return {
    key,
    mode: 'flat',
    width: columns,
    title: name,
    type: sanitizeText(agentType ?? ''),
    status,
    processStatus: false,
    statusColor: undefined,
    borderColor,
    arrivalColor,
    dimmed: undefined,
    model: modelName(card.model),
    effort,
    branch: card.branch,
    worktree: undefined,
    fallbackLead: status,
    description: { grid: '', fallback: '' },
    message: messageText === undefined ? undefined : { dir: message?.dir ?? 'down', text: messageText },
    cellFields: messageText === undefined ? [name] : [name, Array.from(messageText).length === SNIPPET && messageText.endsWith('…') ? messageText.slice(0, -1) : messageText],
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function snippet(source: string): string {
  for (const line of source.split('\n')) {
    const text = sanitizeText(line)
    if (!text) continue

    const points = Array.from(text)

    return points.length > SNIPPET ? `${points.slice(0, SNIPPET - 1).join('')}…` : text
  }

  return ''
}

async function changeNodes($: Dollar, change: (nodes: AgentNode[]) => AgentNode[], now?: number): Promise<void> {
  await update($, agentNodes, nodes => change(nodes).map(node => stampFinished(node, now)))
}

function effortSnapshot(info: AgentInfo, previous?: AgentNode): Pick<AgentNode, 'effortSet' | 'effortRan' | 'model'> {
  const effortSet = parseEffort(info.effort)
  const effortRan = parseEffort(info.lastRequest?.effort) ?? previous?.effortRan
  const model =
    typeof info.model === 'string' && modelName(info.model) !== undefined ? info.model : previous?.model

  return {
    ...(effortSet === undefined ? {} : { effortSet }),
    ...(effortRan === undefined ? {} : { effortRan }),
    ...(model === undefined ? {} : { model }),
  }
}

function withEffort(node: AgentNode, info: AgentInfo | undefined): AgentNode {
  if (info === undefined) return node
  const { effortSet: _set, effortRan: _ran, model: _model, ...rest } = node

  return { ...rest, ...effortSnapshot(info, node) }
}

function nodeOf(info: AgentInfo, previous?: AgentNode, allListed: AgentInfo[] = [], previousNodes: AgentNode[] = [], graph?: PipelineGraph): AgentNode {
  const attempt = graph?.attempts[info.id]
  const role = graph ? Object.values(graph.roles).find(r => r.agentIds.includes(info.id)) : undefined
  const specialist = attempt
    ? {
      isSpecialist: true,
      ...(attempt.sliceId !== undefined ? { sliceId: attempt.sliceId } : {}),
      assignment: attempt.assignment,
      attemptNumber: attempt.number,
      ...(attempt.sliceMismatch !== undefined ? { sliceMismatch: attempt.sliceMismatch } : {}),
    }
    : previous?.isSpecialist !== undefined
      ? {
        isSpecialist: previous.isSpecialist,
        ...(previous.sliceId !== undefined ? { sliceId: previous.sliceId } : {}),
        ...(previous.assignment !== undefined ? { assignment: previous.assignment } : {}),
        ...(previous.attemptNumber !== undefined ? { attemptNumber: previous.attemptNumber } : {}),
        ...(previous.sliceMismatch !== undefined ? { sliceMismatch: previous.sliceMismatch } : {}),
      }
      : specialistMetaFromList(info, allListed, previousNodes)
  const roleStatus = role?.statusText ?? previous?.roleStatus

  return {
    id: info.id,
    ...(info.parentId === undefined ? {} : { parentId: info.parentId }),
    type: info.type,
    ...(info.name === undefined ? {} : { name: info.name }),
    label: info.description,
    status: mapListedStatus(info.status),
    ...(previous?.message === undefined ? {} : { message: previous.message }),
    ...(previous?.received === undefined ? {} : { received: previous.received }),
    ...(previous?.finishedAt === undefined ? {} : { finishedAt: previous.finishedAt }),
    ...(roleStatus === undefined ? {} : { roleStatus }),
    ...effortSnapshot(info, previous),
    ...specialist,
  }
}

function rebuildNodes(previous: AgentNode[], listed: AgentInfo[], dropped: string[], graph?: PipelineGraph): AgentNode[] {
  const local = listed.filter(agent => agent.kind === 'local_agent')
  const byId = new Map(local.map(agent => [agent.id, agent] as const))
  const known = new Set(previous.map(node => node.id))
  const kept = previous.flatMap(node => {
    const info = byId.get(node.id)
    if (info) return [nodeOf(info, node, local, previous, graph)]

    return FINISHED_NODE_STATUSES.has(node.status) ? [node] : []
  })
  const added = local
    .filter(agent => !known.has(agent.id) && (!dropped.includes(agent.id) || ACTIVE_STATUSES.has(agent.status)))
    .sort((a, b) => a.startTime - b.startTime)
    .map(agent => nodeOf(agent, undefined, local, previous, graph))

  return [...kept, ...added]
}

function gutterLines(node: AgentNode, height: number, last: boolean): string {
  const marker = node.message === undefined ? '─' : node.message.dir === 'down' ? '▶' : '◀'
  const junction = last ? '└' : '├'

  return Array.from({ length: height }, (_, line) => {
    if (line === 0) return `│${' '.repeat(LANE - 1)}`
    if (line === 1) return `${junction}${'─'.repeat(ARROW - 1)}${marker}${' '.repeat(PAD)}`

    return last ? ' '.repeat(LANE) : `│${' '.repeat(LANE - 1)}`
  }).join('\n')
}

function inlineMessage(node: AgentNode): AgentMessage | undefined {
  const outgoing = node.message
  if (outgoing?.dir === 'up' && (node.received === undefined || outgoing.at === undefined
    || (node.received.at ?? -Infinity) < outgoing.at)) return outgoing

  return node.received ?? (outgoing?.at === undefined ? outgoing : undefined)
}

function nodeCardView(node: AgentNode, width: number, status: string, borderColor: string, dimmed: boolean, arrivalColor?: string, effort: EffortView = {}, rawModel?: string, worktree?: WorktreeInfo): CardView {
  const key = `card-${node.id}`
  const model = modelName(rawModel)
  const typeName = normalizeRenderText(sanitizeText(node.type))
  const type = typeName || 'agent'
  const title = normalizeRenderText(sanitizeText(node.name ?? '')) || typeName || 'agent'
  const label = normalizeRenderText(sanitizeText(node.label))
  const message = inlineMessage(node)
  const sliceId = node.sliceId === undefined ? undefined : normalizeRenderText(node.sliceId)
  const assignment = node.assignment === undefined ? undefined : normalizeRenderText(node.assignment)
  const sliceMismatch = node.sliceMismatch === undefined ? undefined : normalizeRenderText(node.sliceMismatch)
  const roleStatus = node.roleStatus === undefined ? undefined : normalizeRenderText(node.roleStatus)
  const effectiveStatus = normalizeRenderText(node.roleStatus ?? status)
  const row1 = node.isSpecialist && node.attemptNumber !== undefined
    ? `${type} · #${node.attemptNumber} · ${effectiveStatus}`
    : `${type} · ${effectiveStatus}`
  const description = (includeAttempt: boolean) => node.isSpecialist
    ? (() => {
      const sliceTag = sliceId ?? 'slice ?'
      const assignmentText = assignment !== undefined ? assignment : label
      const mismatchTag = sliceMismatch ? `slice mismatch (${sliceMismatch})` : undefined
      const attempt = includeAttempt && node.attemptNumber !== undefined ? `#${node.attemptNumber}` : undefined
      return [sliceTag, attempt, mismatchTag, assignmentText || (mismatchTag || sliceId ? undefined : '(no description)')]
        .filter((part): part is string => Boolean(part))
        .join(' · ')
    })()
    : (label || '(no description)')
  const statusColor = status === 'failed' ? 'error' : undefined
  const preview = message === undefined ? '' : normalizeRenderText(message.text)

  const first = title !== type ? ` · ${row1}` : ` · ${row1.replace(/^[^·]+ · /, '')}`

  return {
    key,
    mode: 'nested',
    width,
    title,
    type,
    status: effectiveStatus,
    processStatus: node.roleStatus !== undefined,
    statusColor,
    borderColor,
    arrivalColor,
    dimmed,
    model,
    effort,
    branch: undefined,
    worktree,
    fallbackLead: first,
    description: { grid: description(true), fallback: description(false) },
    message: message === undefined ? undefined : { dir: message.dir, text: preview },
    cellFields: [
      title,
      typeName,
      label,
      sliceId ?? '',
      assignment ?? '',
      sliceMismatch ?? '',
      roleStatus ?? '',
      preview.replace(/…$/, ''),
    ],
  }
}

function renderNodeCard(elements: Pick<ElementTable, 'Box' | 'Text'>, ...args: Parameters<typeof nodeCardView>) {
  return renderCard(elements, nodeCardView(...args))
}

function renderPipeline(
  { Box, Text }: Pick<ElementTable, 'Box' | 'Text'>,
  graph: PipelineGraph,
  markers: AdvisorMarker[],
  markerColor: string,
  listedStatus: (agentId: string) => AgentNode['status'] | undefined,
) {
  if (!hasPipelineData(graph) && !markers.some(m => findRoleByAgentId(graph, m.loop) !== undefined)) return null

  const marked = new Set(markers.map(m => m.loop))

  const renderRole = (roleKey: string) => {
    const role = graph.roles[roleKey]
    if (!role) return null
    if (!roleShown(role, rolesSliceAnswers(role, graph, marked), marked)) return null
    const roleSlices = graph.sliceOrder
      .map(k => graph.slices[k])
      .filter((s): s is SliceRecord => s !== undefined && s.roleKey === roleKey)
      .filter(slice => sliceShown(slice, graph.attempts, role, marked))
    const latest = role.agentIds[role.agentIds.length - 1]
    const listed = (role.status === undefined || role.status === 'running') && latest !== undefined ? listedStatus(latest) : undefined
    const roleState = role.statusText ?? (listed === 'waiting' || listed === 'idle' ? listed : role.status ?? 'running')
    const roleMarkers = markers.filter(m => role.agentIds.includes(m.loop))
    const roleTitle = [
      role.subagentType,
      role.latestName ? `"${role.latestName}"` : undefined,
      role.noSlug ? '(no slug)' : undefined,
    ].filter(Boolean).join(' ')

    return (
      <Box key={`role-${roleKey}`} flexDirection="column">
        <Text wrap="truncate-end">{normalizeRenderText(`  ${roleTitle} · ${roleState}`)}</Text>
        {roleMarkers.length > 0 ? (
          <Text key={`advisor-role-${roleKey}`} color={markerColor} wrap="truncate-end">{`    ${markerText(roleMarkers)}`}</Text>
        ) : null}
        {role.unmatchedBlocked?.length ? (
          <Text wrap="truncate-end" color="error">{normalizeRenderText(`    BLOCKED (unmatched): ${role.unmatchedBlocked.join(', ')}`)}</Text>
        ) : null}
        {roleSlices.map(slice => {
          const sLabel = slice.id ? `slice ${slice.id}` : 'slice ?'
          const sState = sliceStatus(slice, graph.attempts, role)
          return (
            <Box key={`slice-${slice.key}`} flexDirection="column">
              <Text wrap="truncate-end">{normalizeRenderText(`    ${sLabel} · ${sState}`)}</Text>
              {slice.attemptIds.map(aid => {
                const att = graph.attempts[aid]
                if (!att || !attemptShown(att, slice, marked)) return null
                const mismatch = att.sliceMismatch ? ` · slice mismatch (${att.sliceMismatch})` : ''
                const dispName = att.name ? ` "${att.name}"` : ''
                const attemptMarkers = markers.filter(m => m.loop === att.agentId)
                return (
                  <Box key={`attempt-${aid}`} flexDirection="row">
                    <Text wrap="truncate-end">{normalizeRenderText(`      #${att.number} ${att.subagentType}${dispName} disp ${att.agentId} · ${att.status}${mismatch}`)}</Text>
                    {attemptMarkers.length > 0 ? (
                      <Text color={markerColor} wrap="truncate-end">{` · ${markerText(attemptMarkers)}`}</Text>
                    ) : null}
                  </Box>
                )
              })}
            </Box>
          )
        })}
      </Box>
    )
  }

  const mainRoles = graph.roleOrder.filter(k => graph.roles[k]?.planKey === 'main')

  return (
    <Box key="pipeline" flexDirection="column">
      {mainRoles.map(renderRole)}
      {graph.planOrder.map(planKey => {
        const plan = graph.plans[planKey]
        if (!plan || !planShown(plan, graph, marked)) return null
        return (
          <Box key={`plan-${planKey}`} flexDirection="column">
            <Text bold wrap="truncate-end">{normalizeRenderText(`plan ${planKey}`)}</Text>
            {plan.roleKeys.map(renderRole)}
          </Box>
        )
      })}
    </Box>
  )
}

function renderBranch(elements: BranchElements, view: TreeView, node: AgentNode, depth: number, last: boolean) {
  const { Box, Text, Client } = elements
  const kids = view.children.get(node.id) ?? []
  const height = CARD_ROWS * subtreeSize(node, view.children)
  const resting = gutterLines(node, height, last)
  const transits = view.overlays.get(node.id)

  return (
    <Box key={`branch-${node.id}`} flexDirection="row">
      <Box key={`gutter-${node.id}`} mono width={LANE} flexDirection="column">
        <Text>{resting}</Text>
      </Box>
      <Box flexDirection="column">
        {renderNodeCard(elements, node, view.columns - LANE * depth, view.status(node), view.color(node.type), view.dimmed(node), view.flash.get(node.id), view.effort(node), view.model(node), view.worktree(node))}
        {kids.map((kid, index) => renderBranch(elements, view, kid, depth + 1, index === kids.length - 1))}
      </Box>
      {Client && transits ? (
        <Box mono position="absolute" top={0} left={0} width={LANE} height={height}>
          <Client key={`pulse-${node.id}`} module="./pulse.tsx" props={{ resting, transits, arrow: ARROW }} width={LANE} height={height} />
        </Box>
      ) : null}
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
  await $.ui.status(normalizeRenderText(statusText(id)))
}

const ENDED_AGENT_STATUSES = new Set(['completed', 'failed', 'killed'])

function reconcileNodes(nodes: AgentNode[], listed: AgentInfo[]): AgentNode[] {
  const byId = new Map(listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const))

  return nodes.map(current => {
    const info = byId.get(current.id)
    const node = withEffort(current, info)
    if (!ACTIVE_STATUSES.has(node.status)) return node

    if (info === undefined) return { ...node, status: 'stopped' }

    return ENDED_AGENT_STATUSES.has(info.status) ? { ...node, status: mapListedStatus(info.status) } : node
  })
}

function newerMessage(previous: AgentMessage | null | undefined, message: AgentMessage): AgentMessage {
  if (previous?.at === undefined || message.at === undefined) return message
  if (previous.at > message.at) return previous
  if (previous.at === message.at && (previous.seq ?? 0) > (message.seq ?? 0)) return previous
  return message
}

async function deliverMessage($: Dollar, node: AgentNode, message: AgentMessage): Promise<string> {
  const recipient = message.dir === 'down'
    ? node.id
    : node.parentId
  const nodes = await read($, agentNodes)
  if (recipient === undefined || (message.dir === 'up' && !nodes.some(candidate => candidate.id === recipient))) {
    await update($, rootMessage, previous => newerMessage(previous, message))
    return 'root-agent'
  }

  await update($, agentNodes, current => current.map(candidate => candidate.id === recipient
    ? { ...candidate, received: newerMessage(candidate.received, message) }
    : candidate))
  return recipient
}

function arrivalMessage(route: PacketRoute): AgentMessage {
  return {
    dir: route.dir,
    text: route.node.message?.text ?? '',
    at: route.at + route.durationMs,
    ...(route.seq === undefined ? {} : { seq: route.seq }),
  }
}

function arrivalIds(data: unknown): string[] {
  if (typeof data !== 'object' || data === null || !('arrivals' in data) || !Array.isArray(data.arrivals)) return []

  return data.arrivals.filter((id): id is string => typeof id === 'string')
}

type Flow = {
  motion: boolean
  ttl: number
  deliveryTimer: ReturnType<Dollar['clock']['after']> | undefined
  deliveryGeneration: number
  expiryTimer: ReturnType<Dollar['clock']['after']> | undefined
  expiryGeneration: number
  delivered: Set<string>
}

async function queueDeliveries($: Dollar, flow: Flow): Promise<void> {
  const generation = ++flow.deliveryGeneration
  const now = await optional(() => $.clock.now())
  if (now === undefined || generation !== flow.deliveryGeneration) return

  const { topLevel, children } = nodeTree(drawnNodes(await read($, agentNodes)))
  if (generation !== flow.deliveryGeneration) return

  const routes = packetRoutes(topLevel, children)
  flow.delivered = new Set(routes.filter(route => flow.delivered.has(route.id)).map(route => route.id))
  flow.deliveryTimer?.cancel()
  flow.deliveryTimer = undefined
  let nextAt = Infinity
  for (const route of routes) {
    if (flow.delivered.has(route.id)) continue

    const message = arrivalMessage(route)
    const at = message.at!
    if (at > now && flow.motion) {
      nextAt = Math.min(nextAt, at)
    } else {
      flow.delivered.add(route.id)
      await deliverMessage($, route.node, message)
    }
  }
  if (nextAt < Infinity && generation === flow.deliveryGeneration) {
    flow.deliveryTimer = $.clock.after(nextAt - now, () => { void queueDeliveries($, flow).catch(() => {}) })
  }
}

function drawnNodes(nodes: AgentNode[]): AgentNode[] {
  return nodes.filter(node => node.provisional !== true)
}

function expiryPlan(flow: Flow, nodes: AgentNode[], now: number) {
  let flightUntil = -Infinity
  if (flow.motion) {
    const tree = nodeTree(nodes)
    for (const { at, durationMs } of packetRoutes(tree.topLevel, tree.children)) {
      flightUntil = Math.max(flightUntil, at + durationMs)
    }
  }
  return expireFinished(nodes, now, flow.ttl, flightUntil, flow.motion)
}

async function refreshExpiry($: Dollar, flow: Flow): Promise<void> {
  const generation = ++flow.expiryGeneration
  flow.expiryTimer?.cancel()
  flow.expiryTimer = undefined
  const now = await optional(() => $.clock.now())
  if (now === undefined || generation !== flow.expiryGeneration) return

  let plan = expiryPlan(flow, await read($, agentNodes), now)
  if (generation !== flow.expiryGeneration) return
  if (plan.removed.length) {
    await update($, agentNodes, nodes => {
      if (generation !== flow.expiryGeneration) return nodes

      plan = expiryPlan(flow, nodes, now)
      return plan.nodes
    })
    if (generation !== flow.expiryGeneration) return
    if (plan.removed.length) await update($, droppedIds, ids => boundDropped([...ids, ...plan.removed]))
  }

  if (generation === flow.expiryGeneration && Number.isFinite(plan.nextAt)) {
    const delay = Math.min(0x7fffffff, Math.max(1, Math.ceil(plan.nextAt - now)))
    flow.expiryTimer = $.clock.after(delay, () => {
      if (generation !== flow.expiryGeneration) return

      void (async () => {
        await queueDeliveries($, flow)
        if (generation !== flow.expiryGeneration) return
        await refreshExpiry($, flow)
        $.ui.invalidate('ui.render')
      })().catch(() => {})
    })
  }
}

export const register: Register = (on, options) => {
  const requestedColumns = options.pane_columns
  const paneColumns = typeof requestedColumns === 'number' && Number.isSafeInteger(requestedColumns) && requestedColumns >= 24
    ? requestedColumns
    : 96
  const roleCache: RoleCache = { roles: new Map(), directories: undefined }
  const motion = options.motion !== false
  const ttl = finishedLifetime(options.finished_ttl_seconds)
  const usage = createUsage(motion, PANE)
  const worktree = createWorktree()
  let packetFaulted = false
  const flow: Flow = {
    motion,
    ttl,
    deliveryTimer: undefined,
    deliveryGeneration: 0,
    expiryTimer: undefined,
    expiryGeneration: 0,
    delivered: new Set<string>(),
  }
  // Route ids are `${node.id}:${dir}:${at}` (plus `:${seq}` on same-ms collision).
  // Track counts only for the current millisecond so memory stays bounded while
  // keeping true clock timestamps on messages, finishedAt, and delivery timers.
  let lastStampAt = -Infinity
  let nextSeq = 0
  const sameMsCounts = new Map<string, number>()
  const nextMessageSeq = (key: string, at: number | undefined): number | undefined => {
    if (at === undefined) return undefined
    if (at > lastStampAt) {
      lastStampAt = at
      sameMsCounts.clear()
    } else if (at < lastStampAt) {
      nextSeq += 1
      return nextSeq
    }
    const count = sameMsCounts.get(key) ?? 0
    sameMsCounts.set(key, count + 1)
    if (count === 0) return undefined
    nextSeq += 1
    return nextSeq
  }
  const flashes = new Map<RenderSurface, Map<string, string>>()
  const cachedRoutes = createRouteCache()

  on('session.measure', async ($, e, next) => {
    await optional(() => usage.measure({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e))
    return next(e)
  })

  on('ui.message', { component: 'Pane', element: 'usage-motion' }, async ($, e, next) => {
    await optional(async () => usage.message({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e))
    return next(e)
  })

  on('ui.fault', { component: 'Pane', element: 'usage-motion' }, async ($, e, next) => {
    await optional(async () => usage.fault({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e))
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    let listed: Awaited<ReturnType<Dollar['agent']['list']>> | undefined
    async function rebuildAtStart(): Promise<void> {
      roleCache.roles.clear()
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
      listed = await optional(() => $.agent.list())
      if (Array.isArray(listed)) {
        const roster = listed
        const activeChildren = roster
          .filter(agent => agent.kind === 'local_agent' && ACTIVE_STATUSES.has(agent.status) && agent.parentId === undefined)
          .map(agent => agent.id)
        await update($, bossAgents, () => activeChildren)
        const marked = await optional(async () => new Set(ensureAdvisor(await read($, advisor)).markers.map(m => m.loop)))
        let currentGraph: PipelineGraph | undefined
        await update($, pipeline, current => {
          const reconciled = reconcileGraphWithList(current, roster)
          currentGraph = marked ? pruneGraph(reconciled, marked) : reconciled
          return currentGraph
        })
        const dropped = await read($, droppedIds)
        const now = await optional(() => $.clock.now())
        await changeNodes($, nodes => rebuildNodes(nodes, roster, dropped, currentGraph), now)
        const revived = roster
          .filter(agent => agent.kind === 'local_agent' && dropped.includes(agent.id) && ACTIVE_STATUSES.has(agent.status))
          .map(agent => agent.id)
        if (revived.length) await update($, droppedIds, ids => ids.filter(id => !revived.includes(id)))
        await update($, droppedIds, ids => boundDropped(ids, new Set(roster.map(a => a.id))))
      }
      await queueDeliveries($, flow)
      await refreshExpiry($, flow)
    }

    await optional(() => rebuildAtStart())
    await optional(() => usage.seed({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }))
    await optional(() => worktree.refresh({
      cwd: () => $.session.cwd(),
      agents: () => $.agent.list(),
      list: input => $.vcs.list(input),
      detect: input => $.vcs.detect(input),
      invalidate: () => $.ui.invalidate('ui.render'),
    }, {
      roster: Array.isArray(listed) ? listed : [],
    }))
    await optional(() => update($, advisor, s => ensureAdvisor(s)))
    await optional(() => showStatus($))
    await optional(() => $.command.register({
      name: COMMAND,
      description: 'Toggle the Pipeline flow pane',
    }))

    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.agent_id !== undefined) return next(e)
    const sessionId = await optional(() => $.session.id())
    const info = await optional(() => $.session.info())
    await optional(() => update($, identity, (): Identity => ({
      ...pick('sessionTitle', e.session_title),
      ...pick('classicAgentType', e.agent_type),
      ...pick('infoAgentType', info?.agentType),
      ...pick('sessionId', sessionId),
    })))
    await optional(() => showStatus($))
    try {
      if (e.source === 'clear' || e.source === 'resume' || e.source === 'fork') await resetAdvisorConversation($)
    } catch {}

    return next(e)
  })

  on('classic.PostModelSwitch', async ($, e, next) => {
    try {
      await $.ui.invalidate('ui.render')
    } catch {}

    return next(e)
  })

  on('classic.CwdChanged', async ($, e, next) => {
    await optional(async () => worktree.cwdChanged({
      cwd: () => $.session.cwd(),
      agents: () => $.agent.list(),
      list: input => $.vcs.list(input),
      detect: input => $.vcs.detect(input),
      invalidate: () => $.ui.invalidate('ui.render'),
    }, e))
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const uses = advisorUses(result)
    if (uses.length) {
      try {
        const graph = ensureGraph(await read($, pipeline))
        const openMainAgents = await read($, bossAgents)
        const id = await read($, identity)
        const current = ensureAdvisor(await read($, advisor))
        const loop = e.agentId ?? 'main'
        const rootIsBoss = (id.classicAgentType || id.infoAgentType) === 'boss'
        const reason = classifyAdvisor({ loop, rootIsBoss, advisor: current, graph, openMainAgents })
        const markers: AdvisorMarker[] = uses.map(use => ({
          id: use.id,
          loop,
          turnId: e.turnId,
          stepIndex: e.index,
          requestSeq: current.requestSeq,
          reason,
          ...(typeof use.startedAt === 'number' ? { startedAt: use.startedAt } : {}),
          ...(typeof use.endedAt === 'number' ? { endedAt: use.endedAt } : {}),
        }))
        await update($, advisor, s => addMarkers(ensureAdvisor(s), markers))
        $.ui.invalidate('ui.render')
      } catch {}
    }
    return result
  })

  on('turn.step', { model: /./ }, async function* ($, e, next) {
    const ran = e.agentId === undefined ? parseEffort(e.effort) : undefined
    if (ran !== undefined) {
      try {
        const stored: { ran?: EffortValue } = await read($, mainEffort)
        if (stored.ran !== ran) await update($, mainEffort, p => p.ran === ran ? p : { ran })
      } catch {}
    }

    return yield* next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    if (isPersonPrompt(e, r)) {
      try {
        const graph = ensureGraph(await read($, pipeline))
        const open = await read($, bossAgents)
        await update($, advisor, s => startRequest(ensureAdvisor(s), allFinished(graph, open)))
      } catch {}
    }
    return r
  })

  on('session.load', async ($, e, next) => {
    const r = await next(e)
    if (swapBound(r)) {
      try {
        await resetAdvisorConversation($)
      } catch {}
    }
    return r
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await optional(() => update($, bossWorking, (): boolean => true))

    const result = await next(e)
    try {
      $.ui.invalidate('ui.render')
    } catch {}
    return result
  })

  on('turn.complete', async ($, e, next) => {
    // The mod's own work is swallowed on failure so the event always reaches
    // next (B-260), the way session.start swallows its rebuild.
    if (e.agentId === undefined) {
      await optional(async () => {
        await update($, bossWorking, (): boolean => false)
        const listed = await optional(() => $.agent.list())
        if (Array.isArray(listed)) {
          const activeChildren = listed
            .filter(agent => agent.kind === 'local_agent' && ACTIVE_STATUSES.has(agent.status) && agent.parentId === undefined)
            .map(agent => agent.id)
          await update($, bossAgents, tracked => tracked.filter(id => activeChildren.includes(id)))
          const marked = await optional(async () => new Set(ensureAdvisor(await read($, advisor)).markers.map(m => m.loop)))
          await update($, pipeline, current => {
            const reconciled = reconcileGraphWithList(current, listed)
            return marked ? pruneGraph(reconciled, marked) : reconciled
          })
          const now = await optional(() => $.clock.now())
          await changeNodes($, nodes => reconcileNodes(nodes, listed), now)
          await update($, droppedIds, ids => boundDropped(ids, new Set(listed.map(a => a.id))))
          await queueDeliveries($, flow)
          await refreshExpiry($, flow)
          await worktree.reconcile({
            cwd: () => $.session.cwd(),
            agents: () => $.agent.list(),
            list: input => $.vcs.list(input),
            detect: input => $.vcs.detect(input),
            invalidate: () => $.ui.invalidate('ui.render'),
          }, { roster: listed })
        }
      })
    }

    const result = await next(e)
    try {
      $.ui.invalidate('ui.render')
    } catch {}
    return result
  })

  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const result = await next(e)
    await optional(async () => {
      if (e.agentId === undefined && !('deny' in result) && !result.isError) {
        const task = typeof result.result === 'object' && result.result !== null && 'task' in result.result
          ? (result.result as { task?: { subject?: unknown } }).task
          : undefined
        const subject = typeof task?.subject === 'string' && task.subject.trim()
          ? task.subject
          : str(e.subject)
        if (subject) {
          let updatedGraph: PipelineGraph | undefined
          await update($, pipeline, current => {
            updatedGraph = recordTaskCreate(current, subject)
            return updatedGraph
          })
          if (updatedGraph) {
            const synced = updatedGraph
            await changeNodes($, nodes => nodes.map(node => syncNodeAttempt(node, synced)))
          }
          $.ui.invalidate('ui.render')
        }
      }
    })

    return result
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    await optional(async () => {
      const { agentId } = result
      const bossSpawn = agentId !== undefined && e.parentAgentId === undefined && e.isTeammate === undefined && e.workflow === undefined
      let spawnSeq: number | undefined
      if (bossSpawn && e.fork !== true && str(e.subagentType) !== 'fork') {
        try {
          await update($, advisor, s => {
            const nextAdvisor = recordMainSpawn(ensureAdvisor(s), str(e.subagentType))
            spawnSeq = nextAdvisor.mainSpawnSeq
            return nextAdvisor
          })
        } catch {}
      }

      if (typeof agentId === 'string' && e.isTeammate === undefined && e.workflow === undefined) {
        const text = snippet(str(e.prompt))
        const at = await optional(() => $.clock.now())
        const seq = nextMessageSeq(`${agentId}:down`, at)
        const message: AgentMessage = {
          dir: 'down',
          text,
          ...(at === undefined ? {} : { at }),
          ...(seq === undefined ? {} : { seq }),
        }

        let spawnMeta: NodeSpawnMeta = { isSpecialist: false }
        let spawnRev = 0
        let spawnTracked = false
        await update($, pipeline, current => {
          const nextPipeline = recordAgentSpawn(current, {
            agentId,
            ...(typeof e.parentAgentId === 'string' ? { parentAgentId: e.parentAgentId } : {}),
            subagentType: str(e.subagentType),
            ...(typeof e.name === 'string' ? { name: e.name } : {}),
            description: str(e.description),
            ...(typeof e.resume?.agentId === 'string' ? { resumeAgentId: e.resume.agentId } : {}),
          })
          spawnMeta = nextPipeline.nodeMeta
          spawnRev = nextPipeline.graph.rev
          spawnTracked = nextPipeline.graph.attempts[agentId] !== undefined || findRoleByAgentId(nextPipeline.graph, agentId) !== undefined
          return nextPipeline.graph
        })

        if (bossSpawn && spawnSeq !== undefined && spawnMeta.settled !== undefined) {
          const targetSeq = spawnSeq
          try {
            await update($, advisor, s => restampLeadReport(ensureAdvisor(s), agentId, targetSeq))
          } catch {}
        }

        const resuming = typeof e.resume?.agentId === 'string'
        let spawnSettled = false
        await changeNodes($, previous => {
          const existing = previous.find(node => node.id === agentId)
          if (existing === undefined) {
            spawnSettled = spawnMeta.settled !== undefined
            return [
              ...previous,
              {
                id: agentId,
                ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
                type: str(e.subagentType),
                ...(typeof e.name === 'string' ? { name: e.name } : {}),
                label: str(e.description),
                status: spawnMeta.settled?.status ?? 'running',
                message,
                ...(at === undefined ? { received: message } : {}),
                isSpecialist: spawnMeta.isSpecialist,
                ...(spawnMeta.sliceId !== undefined ? { sliceId: spawnMeta.sliceId } : {}),
                ...(spawnMeta.assignment !== undefined ? { assignment: spawnMeta.assignment } : {}),
                ...(spawnMeta.attemptNumber !== undefined ? { attemptNumber: spawnMeta.attemptNumber } : {}),
                ...(spawnMeta.sliceMismatch !== undefined ? { sliceMismatch: spawnMeta.sliceMismatch } : {}),
                ...(spawnMeta.roleStatus !== undefined ? { roleStatus: spawnMeta.roleStatus } : {}),
                graphRev: spawnRev,
              },
            ]
          }

          // A tracked agent that reads finished with no report applied has lost its report: it runs again.
          spawnSettled = spawnMeta.settled !== undefined || (!resuming && FINISHED_NODE_STATUSES.has(existing.status) && !spawnTracked)
          return previous.map(node => {
            if (node.id !== agentId) return node
            if (spawnSettled) {
              const { roleStatus: _prevRoleStatus, sliceMismatch: _prevMismatch, provisional: _provisional, ...rest } = node
              return {
                ...rest,
                ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
                type: str(e.subagentType),
                ...(typeof e.name === 'string' ? { name: e.name } : {}),
                label: str(e.description),
                status: FINISHED_NODE_STATUSES.has(node.status) ? node.status : spawnMeta.settled?.status ?? node.status,
                isSpecialist: spawnMeta.isSpecialist,
                ...(spawnMeta.sliceId !== undefined ? { sliceId: spawnMeta.sliceId } : {}),
                ...(spawnMeta.assignment !== undefined ? { assignment: spawnMeta.assignment } : {}),
                ...(spawnMeta.attemptNumber !== undefined ? { attemptNumber: spawnMeta.attemptNumber } : {}),
                ...(spawnMeta.sliceMismatch !== undefined ? { sliceMismatch: spawnMeta.sliceMismatch } : {}),
                graphRev: spawnRev,
              }
            }
            const { roleStatus: _prevRoleStatus, sliceMismatch: _prevMismatch, provisional: _provisional, ...rest } = node
            return {
              ...rest,
              ...(node.provisional === true
                ? {
                  ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
                  type: str(e.subagentType),
                  ...(typeof e.name === 'string' ? { name: e.name } : {}),
                  label: str(e.description),
                }
                : {}),
              status: 'running',
              ...(text ? { message } : {}),
              ...(at === undefined ? { received: message } : {}),
              isSpecialist: spawnMeta.isSpecialist,
              ...(spawnMeta.sliceId !== undefined ? { sliceId: spawnMeta.sliceId } : {}),
              ...(spawnMeta.assignment !== undefined ? { assignment: spawnMeta.assignment } : {}),
              ...(spawnMeta.attemptNumber !== undefined ? { attemptNumber: spawnMeta.attemptNumber } : {}),
              ...(spawnMeta.sliceMismatch !== undefined ? { sliceMismatch: spawnMeta.sliceMismatch } : {}),
              ...(spawnMeta.roleStatus !== undefined ? { roleStatus: spawnMeta.roleStatus } : {}),
              graphRev: spawnRev,
            }
          })
        }, at)
        if (bossSpawn && !spawnSettled) {
          await update($, bossAgents, tracked => (tracked.includes(agentId) ? tracked : [...tracked, agentId]))
        }
        await update($, droppedIds, ids => (ids.includes(agentId) ? ids.filter(id => id !== agentId) : ids))
        await queueDeliveries($, flow)
        await refreshExpiry($, flow)
        await worktree.refresh({
          cwd: () => $.session.cwd(),
          agents: () => $.agent.list(),
          list: input => $.vcs.list(input),
          detect: input => $.vcs.detect(input),
          invalidate: () => $.ui.invalidate('ui.render'),
        })
      }

      $.ui.invalidate('ui.render')
    })
    return result
  })

  on('agent.report', async ($, e, next) => {
    // The mod's own work is swallowed on failure so next always runs and its
    // answer always returns (B-261), the way session.start swallows its rebuild.
    if (e.parentAgentId === undefined) {
      await optional(() => update($, bossAgents, tracked => tracked.filter(id => id !== e.agentId)))
    }

    const result = await next(e)
    await optional(async () => {
      const at = await optional(() => $.clock.now())
      const seq = nextMessageSeq(`${e.agentId}:up`, at)
      const listing = await optional(() => $.agent.list())
      const reporting = Array.isArray(listing) ? listing.find(agent => agent.kind === 'local_agent' && agent.id === e.agentId) : undefined
      const message: AgentMessage = {
        dir: 'up',
        text: snippet(str(e.text)),
        ...(at === undefined ? {} : { at }),
        ...(seq === undefined ? {} : { seq }),
      }

      let outcome: ReportPipelineOutcome | undefined
      await update($, pipeline, current => {
        outcome = recordAgentReport(current, {
          agentId: e.agentId,
          ...(typeof e.parentAgentId === 'string' ? { parentAgentId: e.parentAgentId } : {}),
          subagentType: str(e.subagentType),
          status: e.status,
          text: str(e.text),
          ...(at === undefined ? {} : { at }),
        })
        return outcome.graph
      })

      const reportGraph = outcome?.graph ?? ensureGraph(await read($, pipeline))
      const reportRole = findRoleByAgentId(reportGraph, e.agentId)
      const reportType = reportRole?.subagentType ?? str(e.subagentType)
      try {
        if (isLeadType(reportType) && (reportRole !== undefined || e.parentAgentId === undefined)) {
          await update($, advisor, s => recordLeadReport(ensureAdvisor(s), {
            agentId: e.agentId,
            subagentType: reportType,
            text: str(e.text),
          }))
        }
      } catch {}

      const dropped = await read($, droppedIds)
      await changeNodes($, nodes => {
        const mapped = nodes.map(node => {
          if (node.id !== e.agentId) {
            return outcome ? syncNodeAttempt(node, outcome.graph) : node
          }
          const updated = outcome !== undefined && outcome.graph.rev >= (node.graphRev ?? -1) ? outcome.updatedAttempt : undefined
          const { sliceMismatch: _prevMismatch, ...rest } = withEffort(node, reporting)
          return {
            ...rest,
            status: e.status,
            message,
            ...(outcome?.roleStatus !== undefined ? { roleStatus: outcome.roleStatus } : {}),
            ...(updated?.sliceId !== undefined ? { sliceId: updated.sliceId } : {}),
            ...(updated?.attemptNumber !== undefined ? { attemptNumber: updated.attemptNumber } : {}),
            ...(updated?.sliceMismatch !== undefined ? { sliceMismatch: updated.sliceMismatch } : {}),
            ...(updated !== undefined && outcome !== undefined ? { graphRev: outcome.graph.rev } : {}),
          }
        })
        if (nodes.some(node => node.id === e.agentId) || dropped.includes(e.agentId)) return mapped
        return [
          ...mapped,
          {
            id: e.agentId,
            ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
            type: str(e.subagentType),
            label: '',
            status: e.status,
            message,
            provisional: true,
          },
        ]
      }, at)
      if (at === undefined) {
        const sender = (await read($, agentNodes)).find(node => node.id === e.agentId)
        if (sender) await deliverMessage($, sender, message)
      }
      await queueDeliveries($, flow)
      await refreshExpiry($, flow)

      $.ui.invalidate('ui.render')
    })
    return result
  })

  on('ui.fault', async ($, e, next) => {
    if (isPulseFault(e, PANE)) {
      packetFaulted = true
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    if (e.requestId !== PANE || e.component !== 'Pane' || !e.element.startsWith('pulse-') || !e.module.endsWith('pulse.tsx')) return next(e)

    const ids = new Set(arrivalIds(e.data))
    if (ids.size === 0) return next(e)

    const nodes = drawnNodes(await read($, agentNodes))
    const { topLevel, children } = nodeTree(nodes)
    const routes = packetRoutes(topLevel, children)
    const colors = await roleColors($, roleCache, nodes.map(node => node.type))
    for (const route of routes) {
      if (!ids.has(route.id) || e.element !== `pulse-${route.node.id}`) continue

      flow.delivered.add(route.id)
      const recipient = await deliverMessage($, route.node, arrivalMessage(route))
      const surfaceFlashes = flashes.get(e.surface) ?? new Map<string, string>()
      flashes.set(e.surface, surfaceFlashes)
      const color = colors.get(route.node.type) ?? NO_AGENT_COLOR
      surfaceFlashes.set(recipient, color)
      $.ui.invalidate('ui.render')
      $.clock.after(ARRIVAL_FLASH_MS, () => {
        surfaceFlashes.delete(recipient)
        $.ui.invalidate('ui.render')
      })
    }

    return next(e)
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

  on('ui.close', async ($, e, next) => {
    if (e.id !== PANE) return next(e)
    const generation = usage.generation()
    try {
      return await next(e)
    } finally {
      const panes = await optional(() => $.ui.panes())
      if (!panes?.some(pane => pane.id === PANE)) usage.close(generation)
    }
  })

  on('ui.open', async ($, e, next) => {
    if (e.id === PANE) usage.open()
    return next(e)
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)
    const generation = usage.generation()
    let clockRead: Promise<number | undefined> | undefined
    const drawNow = () => (clockRead ??= optional(() => $.clock.now()))
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const [
      id,
      working,
      tracked,
      rawNodes,
      rawGraph,
      latestRootMessage,
      listed,
      main,
      mainModel,
      rawAdv,
    ] = await Promise.all([
      read($, identity),
      read($, bossWorking),
      read($, bossAgents),
      read($, agentNodes),
      read($, pipeline),
      read($, rootMessage),
      optional(() => $.agent.list()),
      read($, mainEffort),
      optional(() => $.session.model()),
      read($, advisor),
    ])
    const rootType = id.classicAgentType || id.infoAgentType || 'boss'
    const nodes = drawnNodes(rawNodes)
    const graph = ensureGraph(rawGraph)
    const adv = ensureAdvisor(rawAdv)
    const live = new Map(Array.isArray(listed) ? listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const) : [])
    const bossBusy = Array.isArray(listed)
      ? tracked.some(id => {
        const info = live.get(id)
        return info !== undefined && BUSY_AGENT_STATUSES.has(info.status)
      })
      : tracked.length > 0
    const { topLevel, children } = nodeTree(nodes)
    const [colors, bossSet, now] = await Promise.all([
      roleColors($, roleCache, [rootType, ...nodes.map(node => node.type)]),
      id.classicAgentType || id.infoAgentType ? roleEffort($, roleCache, rootType) : Promise.resolve(undefined),
      motion ? drawNow() : Promise.resolve(undefined),
    ])
    const markerColor = advisorColor(new Set([rootType, ...nodes.map(node => node.type)].map(t => colors.get(t) ?? NO_AGENT_COLOR)))
    const mainMarkers = adv.markers.filter(m => m.loop === 'main')
    const otherMarkers = adv.markers.filter(m => m.loop !== 'main')
    const pipelineMarkers = otherMarkers.filter(m => findRoleByAgentId(graph, m.loop) !== undefined || graph.attempts[m.loop] !== undefined)
    const loopLines: { loop: string; name: string; markers: AdvisorMarker[] }[] = []
    for (const m of otherMarkers) {
      if (findRoleByAgentId(graph, m.loop) !== undefined || graph.attempts[m.loop] !== undefined) continue
      const seen = loopLines.find(l => l.loop === m.loop)
      if (seen) {
        seen.markers.push(m)
        continue
      }
      const node = nodes.find(n => n.id === m.loop)
      loopLines.push({ loop: m.loop, name: node ? sanitizeText(node.name ?? node.type) : m.loop, markers: [m] })
    }
    const columns = e.props.bodyColumns
    const color = (type: string) => colors.get(type) ?? NO_AGENT_COLOR
    const flash = flashes.get(e.surface) ?? new Map<string, string>()
    const overlayNow = overlayClock(packetFaulted, 'Client' in elements, now)
    const view: TreeView = {
      columns,
      children,
      status: node => {
        const attempt = graph.attempts[node.id]
        if (attempt?.status === 'superseded') return 'superseded'
        const info = ACTIVE_STATUSES.has(node.status) ? live.get(node.id) : undefined
        return info ? mapListedStatus(info.status) : node.status
      },
      color,
      overlays: overlayNow === undefined
        ? new Map<string, PacketTransit[]>()
        : packetOverlays(cachedRoutes(nodes, topLevel, children), overlayNow, color),
      flash,
      dimmed: node => expiryDimmed(node, now, ttl),
      effort: node => {
        const info = live.get(node.id)
        const set = info ? parseEffort(info.effort) : node.effortSet
        const ran = (info ? parseEffort(info.lastRequest?.effort) : undefined) ?? node.effortRan

        return {
          ...(set === undefined ? {} : { set }),
          ...(ran === undefined ? {} : { ran }),
        }
      },
      model: node => {
        const info = live.get(node.id)

        return (typeof info?.model === 'string' && modelName(info.model) !== undefined ? info.model : undefined) ?? node.model
      },
      worktree: node => {
        const info = live.get(node.id)
        return info === undefined ? undefined : worktree.worktreeOf(info.cwd)
      },
    }

    const sessionBranch = worktree.sessionBranch()
    const usageHeader = await usage.render({
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e, { generation, now: drawNow })

    return (
      <Box flexDirection="column">
        {usageHeader}
        {id.sessionTitle ? (
          <Box flexDirection="row">
            <Text bold>Session name</Text>
            <Text> {normalizeRenderText(id.sessionTitle)}</Text>
          </Box>
        ) : null}
        {renderCard(elements, bossCardView(columns, {
          key: 'root-agent',
          name: rootType === 'boss' ? 'Boss' : sanitizeText(rootType),
          ...(id.classicAgentType || id.infoAgentType ? { agentType: rootType } : {}),
          status: working || bossBusy ? 'working' : 'idle',
          borderColor: colors.get(rootType) ?? NO_AGENT_COLOR,
          ...(latestRootMessage === null ? {} : { message: latestRootMessage }),
          ...(flash.has('root-agent') ? { arrivalColor: flash.get('root-agent') } : {}),
          ...(typeof mainModel === 'string' ? { model: mainModel } : {}),
          ...(sessionBranch ? { branch: sessionBranch } : {}),
          effort: {
            ...(bossSet === undefined ? {} : { set: bossSet }),
            ...(main.ran === undefined ? {} : { ran: main.ran }),
          },
        }))}
        {mainMarkers.length > 0 ? (
          <Box key="advisor-main">
            <Text color={markerColor} wrap="truncate-end">{markerText(mainMarkers)}</Text>
          </Box>
        ) : null}
        <Box key="tree" flexDirection="column" overflowY="scroll">
          {topLevel.map((node, index) => renderBranch(elements, view, node, 1, index === topLevel.length - 1))}
        </Box>
        {renderPipeline(elements, graph, pipelineMarkers, markerColor, id => {
          const own = live.get(id)
          if (!own) return undefined
          let effective = own
          if (own.name) {
            for (const other of live.values()) {
              if (other.type === own.type && other.name === own.name && other.startTime > effective.startTime) effective = other
            }
          }
          return mapListedStatus(effective.status)
        })}
        {loopLines.map(line => (
          <Box key={`advisor-agent-${line.loop}`}>
            <Text color={markerColor} wrap="truncate-end">
              {normalizeRenderText(markerText(line.markers).replace(/^(advisor(?: x\d+)?) ·/, (_, head: string) => `${head} · agent ${line.name} ·`))}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
