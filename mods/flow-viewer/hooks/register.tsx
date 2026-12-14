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
  startRequest,
  swapBound,
} from './advisor'
import { bottomBorder, effortLabels, fallbackSegment, parseEffort } from './effort'
import type { EffortLabel } from './effort'
import { borderPick, modelName, modelSegment } from './model'
import type { ModelName } from './model'
import { CARD_ROWS, isPulseFault, nodeTree, overlayClock, packetOverlays, packetRoutes, subtreeSize } from './packetRoutes'
import type { PacketRoute, PacketTransit } from './packetRoutes'
import { expireFinished, expiryDimmed, finishedLifetime, stampFinished } from './expiry'
import { createUsage } from './usage'
import {
  bossStatusRow,
  createWorktree,
  fallbackBossBranchSuffix,
  fallbackWorktreeSuffix,
  monoStatusRow,
  monoWorktreeTitleBorders,
  styleWorktreeBorder,
} from './worktree'
import type { WorktreeInfo } from './worktree'
import {
  attemptShown,
  emptyGraph,
  ensureGraph,
  findRoleByAgentId,
  hasPipelineData,
  isLeadType,
  planShown,
  reconcileGraphWithList,
  recordAgentReport,
  recordAgentSpawn,
  recordTaskCreate,
  roleShown,
  rolesSliceAnswers,
  sliceShown,
  sliceStatus,
  specialistMetaFromList,
} from './pipeline'
import type { NodeSpawnMeta, ReportPipelineOutcome } from './pipeline'

type Dollar = Parameters<Hook<'session.start'>>[0]

type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

type EffortView = { set?: EffortValue; ran?: EffortValue }

type AgentCard = {
  key: string
  name: string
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
const GUTTER = 3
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
const ACTIVE_AGENT_STATUSES = new Set(['pending', 'running', 'waiting'])
const AGENT_COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])
const NO_AGENT_COLOR = 'subtle'
const FINISHED_NODE_STATUSES = new Set(['completed', 'failed', 'stopped'])
const PRINTABLE = /^[\x20-\x7e]*$/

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

function displayName(name: string): string {
  return name
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b-\u200d\u2060-\u2064\ufeff]/g, '')
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim()
}

function codepoints(text: string): number {
  return Array.from(text).length
}

type BorderParts = { left: string; model?: string; middle?: string; label?: EffortLabel; right: string }

function borderParts(inside: number, view: EffortView, model?: ModelName): BorderParts {
  const labels = effortLabels(view)
  const pick = borderPick(inside, labels, model)
  if (pick.model !== undefined) {
    if (pick.label) {
      const dashes = inside - pick.model.length - pick.label.text.length - 6

      return { left: '╰─ ', model: pick.model, middle: ` ${'─'.repeat(dashes)} `, label: pick.label, right: ' ─╯' }
    }

    return { left: '╰─ ', model: pick.model, middle: ` ${'─'.repeat(inside - pick.model.length - 3)}╯`, right: '' }
  }

  const border = bottomBorder(inside, labels)
  const label = labels.find(l => border.endsWith(` ${l.text} ─╯`))
  if (!label) return { left: border, right: '' }

  const start = border.length - label.text.length - 3

  return { left: border.slice(0, start), label, right: border.slice(start + label.text.length) }
}

function fallbackParts(view: EffortView, model: ModelName | undefined, room: number): { model: string; effort: string } {
  const modelSeg = modelSegment(model, room)
  if (effortLabels(view).length === 0) return { model: modelSeg, effort: '' }

  const effortSeg = fallbackSegment(view, room - codepoints(modelSeg))
  if (modelSeg && effortSeg) return { model: modelSeg, effort: effortSeg }

  return { model: '', effort: fallbackSegment(view, room) }
}

function renderAgentCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, columns: number, card: AgentCard) {
  const { key, name, status, borderColor, message, arrivalColor, effort = {} } = card
  const model = modelName(card.model)
  const inside = columns - 2
  if (inside < Math.max(7, status.length) || !/^[\x20-\x7e]+$/.test(name)) {
    const fallback = fallbackParts(effort, model, columns - 2 - codepoints(name) - codepoints(status) - 1)
    const suffix = fallbackBossBranchSuffix(columns, [name, ` ${status}`, fallback.model, fallback.effort], card.branch)
    return (
      <Box key={key} flexDirection="row" borderStyle="round" borderColor={arrivalColor ?? borderColor}>
        <Text bold>{name}</Text>
        <Text> {status}</Text>
        {suffix ? <Text dimColor>{suffix}</Text> : null}
        {fallback.model ? <Text>{fallback.model}</Text> : null}
        <Text>{fallback.effort}</Text>
        {message ? <Text wrap="truncate-end">{message.text}</Text> : null}
      </Box>
    )
  }

  const title = name.slice(0, inside - 2).trimEnd()
  const titleSpace = inside - title.length - 2
  const titleLeft = Math.floor(titleSpace / 2)
  const row = bossStatusRow(status, inside, card.branch)
  const bottom = borderParts(inside, effort, model)

  return (
    <Box key={key} mono>
      <Text>
        <Text color={borderColor}>{`╭${'─'.repeat(titleLeft)} `}</Text>
        <Text bold>{title}</Text>
        <Text color={borderColor}>{` ${'─'.repeat(titleSpace - titleLeft)}╮\n│`}</Text>
        <Text>{`${row.leftPad}${row.status}`}</Text>
        {row.branch ? <Text dimColor>{row.branch}</Text> : null}
        <Text>{row.rightPad}</Text>
        <Text color={arrivalColor ?? borderColor}>{'│\n'}</Text>
        {message ? (
          <Text>
            <Text color={arrivalColor ?? borderColor}>{'│ '}</Text>
            <Text wrap="truncate-end">{fit(message.text, inside - 2)}</Text>
            <Text color={borderColor}>{' │\n'}</Text>
          </Text>
        ) : null}
        <Text color={borderColor}>{bottom.left}</Text>
        {bottom.model ? <Text>{bottom.model}</Text> : null}
        {bottom.model ? <Text color={borderColor}>{bottom.middle}</Text> : null}
        {bottom.label ? <Text {...(bottom.label.dim ? { dimColor: true } : {})}>{bottom.label.text}</Text> : null}
        {bottom.label ? <Text color={borderColor}>{bottom.right}</Text> : null}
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
    status: nodeStatus(info.status),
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
    .filter(agent => !known.has(agent.id) && (!dropped.includes(agent.id) || ACTIVE_AGENT_STATUSES.has(agent.status)))
    .sort((a, b) => a.startTime - b.startTime)
    .map(agent => nodeOf(agent, undefined, local, previous, graph))

  return [...kept, ...added]
}

function syncNodeAttempt(node: AgentNode, graph: PipelineGraph): AgentNode {
  const att = graph.attempts[node.id]
  if (!att) return node
  const { sliceMismatch: _prevMismatch, ...rest } = node
  return {
    ...rest,
    ...(att.sliceId !== undefined ? { sliceId: att.sliceId } : {}),
    attemptNumber: att.number,
    ...(att.sliceMismatch !== undefined ? { sliceMismatch: att.sliceMismatch } : {}),
  }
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

function inlineMessage(node: AgentNode): AgentMessage | undefined {
  const outgoing = node.message
  if (outgoing?.dir === 'up' && (node.received === undefined || outgoing.at === undefined
    || (node.received.at ?? -Infinity) < outgoing.at)) return outgoing

  return node.received ?? (outgoing?.at === undefined ? outgoing : undefined)
}

function renderNodeCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, node: AgentNode, width: number, status: string, borderColor: string, dimmed: boolean, arrivalColor?: string, effort: EffortView = {}, rawModel?: string, worktree?: WorktreeInfo) {
  const key = `card-${node.id}`
  const model = modelName(rawModel)
  const type = displayName(node.type) || 'agent'
  const title = displayName(node.name ?? '') || displayName(node.type) || 'agent'
  const label = displayName(node.label)
  const message = inlineMessage(node)
  const effectiveStatus = node.roleStatus ?? status
  const row1 = node.isSpecialist && node.attemptNumber !== undefined
    ? `${type} · #${node.attemptNumber} · ${effectiveStatus}`
    : `${type} · ${effectiveStatus}`
  const row2 = node.isSpecialist
    ? (() => {
      const sliceTag = node.sliceId ?? 'slice ?'
      const assignmentText = node.assignment !== undefined ? node.assignment : label
      const mismatchTag = node.sliceMismatch ? `slice mismatch (${node.sliceMismatch})` : undefined
      return [sliceTag, mismatchTag, assignmentText || (mismatchTag || node.sliceId ? undefined : '(no description)')]
        .filter((part): part is string => Boolean(part))
        .join(' · ')
    })()
    : (label || '(no description)')
  const statusColor = status === 'failed' ? 'error' : undefined
  const row3 = message === undefined
    ? ''
    : `${message.dir === 'down' ? '▶' : '◀'} ${message.text || (message.dir === 'down' ? '(no prompt)' : '(no text)')}`

  const drawable = width >= 11
    && [
      title,
      displayName(node.type),
      label,
      node.sliceId ?? '',
      node.assignment ?? '',
      node.sliceMismatch ?? '',
      node.roleStatus ?? '',
      (message?.text ?? '').replace(/…$/, ''),
    ].every(text => PRINTABLE.test(text))
  if (!drawable) {
    const first = title !== type ? ` · ${row1}` : ` · ${row1.replace(/^[^·]+ · /, '')}`
    const fallback = fallbackParts(effort, model, width - 2 - codepoints(title) - codepoints(first))
    const worktreeTag = fallbackWorktreeSuffix(width, [title, first, fallback.model, fallback.effort], worktree)
    return (
      <Box key={key} flexDirection="column" borderStyle="round" borderColor={arrivalColor ?? borderColor} borderDimColor={dimmed}>
        <Text wrap="truncate-end" dimColor={dimmed}>
          <Text bold>{title}</Text>
          <Text color={statusColor}>{first}</Text>
          {worktreeTag ? <Text dimColor>{worktreeTag}</Text> : null}
          {fallback.model || null}
          {fallback.effort && effortLabels(effort)[0]?.dim ? <Text dimColor>{fallback.effort}</Text> : fallback.effort}
        </Text>
        <Text wrap="truncate-end" dimColor={dimmed}>{row2}</Text>
        <Text wrap="truncate-end" dimColor={dimmed}>{row3 || ' '}</Text>
      </Box>
    )
  }

  const inside = width - 2
  const cells = width - 4
  const shownTitle = title.slice(0, inside - 2).trimEnd()
  const titleSpace = inside - shownTitle.length - 2
  const titleLeft = Math.floor(titleSpace / 2)
  const isWorktree = worktree !== undefined
  const topBorder = monoWorktreeTitleBorders(titleLeft, titleSpace - titleLeft, isWorktree)
  const bottom = styleWorktreeBorder(borderParts(inside, effort, model), isWorktree)
  const statusRow = monoStatusRow(row1, cells, worktree)

  return (
    <Box key={key} mono>
      <Text dimColor={dimmed}>
        <Text color={borderColor}>{topBorder.left}</Text>
        <Text bold>{shownTitle}</Text>
        <Text color={borderColor}>{topBorder.right}</Text>
        <Text color={statusColor}>{statusRow.status}</Text>
        {statusRow.worktree ? <Text dimColor>{statusRow.worktree}</Text> : null}
        {statusRow.pad || null}
        <Text color={borderColor}>{' │\n│ '}</Text>
        <Text>{fit(row2, cells)}</Text>
        <Text color={borderColor}>{' │\n'}</Text>
        <Text color={arrivalColor ?? borderColor}>{'│ '}</Text>
        <Text>{fit(row3, cells)}</Text>
        <Text color={borderColor}>{` │\n${bottom.left}`}</Text>
        {bottom.model ? <Text>{bottom.model}</Text> : null}
        {bottom.model ? <Text color={borderColor}>{bottom.middle}</Text> : null}
        {bottom.label ? <Text {...(bottom.label.dim ? { dimColor: true } : {})}>{bottom.label.text}</Text> : null}
        {bottom.label ? <Text color={borderColor}>{bottom.right}</Text> : null}
      </Text>
    </Box>
  )
}

function renderPipeline(
  { Box, Text }: Pick<ElementTable, 'Box' | 'Text'>,
  graph: PipelineGraph,
  markers: AdvisorMarker[],
  markerColor: string,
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
    const roleState = role.statusText ?? role.status ?? 'running'
    const roleMarkers = markers.filter(m => role.agentIds.includes(m.loop))
    const roleTitle = [
      role.subagentType,
      role.latestName ? `"${role.latestName}"` : undefined,
      role.noSlug ? '(no slug)' : undefined,
    ].filter(Boolean).join(' ')

    return (
      <Box key={`role-${roleKey}`} flexDirection="column">
        <Text wrap="truncate-end">{`  ${roleTitle} · ${roleState}`}</Text>
        {roleMarkers.length > 0 ? (
          <Text key={`advisor-role-${roleKey}`} color={markerColor} wrap="truncate-end">{`    ${markerText(roleMarkers)}`}</Text>
        ) : null}
        {role.unmatchedBlocked?.length ? (
          <Text wrap="truncate-end" color="error">{`    BLOCKED (unmatched): ${role.unmatchedBlocked.join(', ')}`}</Text>
        ) : null}
        {roleSlices.map(slice => {
          const sLabel = slice.id ? `slice ${slice.id}` : 'slice ?'
          const sState = sliceStatus(slice, graph.attempts, role)
          return (
            <Box key={`slice-${slice.key}`} flexDirection="column">
              <Text wrap="truncate-end">{`    ${sLabel} · ${sState}`}</Text>
              {slice.attemptIds.map(aid => {
                const att = graph.attempts[aid]
                if (!att || !attemptShown(att, slice, marked)) return null
                const mismatch = att.sliceMismatch ? ` · slice mismatch (${att.sliceMismatch})` : ''
                const dispName = att.name ? ` "${att.name}"` : ''
                const attemptMarkers = markers.filter(m => m.loop === att.agentId)
                return (
                  <Box key={`attempt-${aid}`} flexDirection="row">
                    <Text wrap="truncate-end">{`      #${att.number} ${att.subagentType}${dispName} disp ${att.agentId} · ${att.status}${mismatch}`}</Text>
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
            <Text bold wrap="truncate-end">{`plan ${planKey}`}</Text>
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
      <Box key={`gutter-${node.id}`} mono width={GUTTER} flexDirection="column">
        <Text>{resting}</Text>
      </Box>
      <Box flexDirection="column">
        {renderNodeCard(elements, node, view.columns - GUTTER * depth, view.status(node), view.color(node.type), view.dimmed(node), view.flash.get(node.id), view.effort(node), view.model(node), view.worktree(node))}
        {kids.map((kid, index) => renderBranch(elements, view, kid, depth + 1, index === kids.length - 1))}
      </Box>
      {Client && transits ? (
        <Box mono position="absolute" top={0} left={0} width={GUTTER} height={height}>
          <Client key={`pulse-${node.id}`} module="./pulse.tsx" props={{ resting, transits }} width={GUTTER} height={height} />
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
  await $.ui.status(statusText(id))
}

const UNFINISHED_NODE_STATUSES = new Set(['running', 'waiting', 'idle'])
const ENDED_AGENT_STATUSES = new Set(['completed', 'failed', 'killed'])

function reconcileNodes(nodes: AgentNode[], listed: AgentInfo[]): AgentNode[] {
  const byId = new Map(listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const))

  return nodes.map(current => {
    const info = byId.get(current.id)
    const node = withEffort(current, info)
    if (!UNFINISHED_NODE_STATUSES.has(node.status)) return node

    if (info === undefined) return { ...node, status: 'stopped' }

    return ENDED_AGENT_STATUSES.has(info.status) ? { ...node, status: nodeStatus(info.status) } : node
  })
}

function newerMessage(previous: AgentMessage | null | undefined, message: AgentMessage): AgentMessage {
  return previous?.at !== undefined && message.at !== undefined && previous.at > message.at ? previous : message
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
  return { dir: route.dir, text: route.node.message?.text ?? '', at: route.at + route.durationMs }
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

  const { topLevel, children } = nodeTree(await read($, agentNodes))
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
    if (plan.removed.length) await update($, droppedIds, ids => [...new Set([...ids, ...plan.removed])])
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
  const flashes = new Map<RenderSurface, Map<string, string>>()

  on('session.measure', async ($, e, next) => {
    await usage.measure({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e)
    return next(e)
  })

  on('ui.message', { component: 'Pane', element: 'usage-motion' }, async ($, e, next) => {
    await usage.message({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e)
    return next(e)
  })

  on('ui.fault', { component: 'Pane', element: 'usage-motion' }, ($, e, next) => {
    usage.fault({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    }, e)
    return next(e)
  })

  on('session.start', async ($, e, next) => {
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
    const listed = await optional(() => $.agent.list())
    if (Array.isArray(listed)) {
      const activeChildren = listed
        .filter(agent => agent.kind === 'local_agent' && ACTIVE_AGENT_STATUSES.has(agent.status) && agent.parentId === undefined)
        .map(agent => agent.id)
      await update($, bossAgents, () => activeChildren)
      let currentGraph: PipelineGraph | undefined
      await update($, pipeline, current => {
        currentGraph = reconcileGraphWithList(current, listed)
        return currentGraph
      })
      const dropped = await read($, droppedIds)
      const now = await optional(() => $.clock.now())
      await changeNodes($, nodes => rebuildNodes(nodes, listed, dropped, currentGraph), now)
      const revived = listed
        .filter(agent => agent.kind === 'local_agent' && dropped.includes(agent.id) && ACTIVE_AGENT_STATUSES.has(agent.status))
        .map(agent => agent.id)
      if (revived.length) await update($, droppedIds, ids => ids.filter(id => !revived.includes(id)))
    }
    await queueDeliveries($, flow)
    await refreshExpiry($, flow)
    await usage.seed({
      now: () => $.clock.now(),
      every: (ms, fn) => $.clock.every(ms, fn),
      invalidate: () => $.ui.invalidate('ui.render'),
      usage: () => $.session.usage(),
      resolve: input => $.ui.resolve(input),
    })
    await worktree.refresh({
      cwd: () => $.session.cwd(),
      agents: () => $.agent.list(),
      list: input => $.vcs.list(input),
      detect: input => $.vcs.detect(input),
      invalidate: () => $.ui.invalidate('ui.render'),
    }, {
      roster: Array.isArray(listed) ? listed : [],
    })

    try {
      await update($, advisor, s => ensureAdvisor(s))
    } catch {}

    await showStatus($)
    await $.command.register({
      name: COMMAND,
      description: 'Toggle the Pipeline flow pane',
    })

    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.agent_id !== undefined) return next(e)
    const sessionId = await optional(() => $.session.id())
    const info = await optional(() => $.session.info())
    await update($, identity, (): Identity => ({
      ...pick('sessionTitle', e.session_title),
      ...pick('classicAgentType', e.agent_type),
      ...pick('infoAgentType', info?.agentType),
      ...pick('sessionId', sessionId),
    }))
    await showStatus($)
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
    await worktree.cwdChanged({
      cwd: () => $.session.cwd(),
      agents: () => $.agent.list(),
      list: input => $.vcs.list(input),
      detect: input => $.vcs.detect(input),
      invalidate: () => $.ui.invalidate('ui.render'),
    }, e)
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
        await update($, pipeline, current => reconcileGraphWithList(current, listed))
        const now = await optional(() => $.clock.now())
        await changeNodes($, nodes => reconcileNodes(nodes, listed), now)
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
    }

    const result = await next(e)
    $.ui.invalidate('ui.render')
    return result
  })

  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const result = await next(e)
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

    return result
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    const { agentId } = result
    if (agentId !== undefined && e.parentAgentId === undefined && e.isTeammate === undefined && e.workflow === undefined) {
      await update($, bossAgents, tracked => (tracked.includes(agentId) ? tracked : [...tracked, agentId]))
      if (e.fork !== true && str(e.subagentType) !== 'fork') {
        try {
          await update($, advisor, s => recordMainSpawn(ensureAdvisor(s), str(e.subagentType)))
        } catch {}
      }
    }

    if (typeof agentId === 'string' && e.isTeammate === undefined && e.workflow === undefined) {
      const text = snippet(str(e.prompt))
      const at = await optional(() => $.clock.now())
      const message: AgentMessage = { dir: 'down', text, ...(at === undefined ? {} : { at }) }

      let spawnMeta: NodeSpawnMeta = { isSpecialist: false }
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
        return nextPipeline.graph
      })

      await changeNodes($, previous => (previous.some(node => node.id === agentId)
        ? previous.map(node => {
          if (node.id !== agentId) return node
          const { roleStatus: _prevRoleStatus, sliceMismatch: _prevMismatch, ...rest } = node
          return {
            ...rest,
            status: 'running',
            ...(text ? { message } : {}),
            ...(at === undefined ? { received: message } : {}),
            isSpecialist: spawnMeta.isSpecialist,
            ...(spawnMeta.sliceId !== undefined ? { sliceId: spawnMeta.sliceId } : {}),
            ...(spawnMeta.assignment !== undefined ? { assignment: spawnMeta.assignment } : {}),
            ...(spawnMeta.attemptNumber !== undefined ? { attemptNumber: spawnMeta.attemptNumber } : {}),
            ...(spawnMeta.sliceMismatch !== undefined ? { sliceMismatch: spawnMeta.sliceMismatch } : {}),
            ...(spawnMeta.roleStatus !== undefined ? { roleStatus: spawnMeta.roleStatus } : {}),
          }
        })
        : [
          ...previous,
          {
            id: agentId,
            ...(typeof e.parentAgentId === 'string' ? { parentId: e.parentAgentId } : {}),
            type: str(e.subagentType),
            ...(typeof e.name === 'string' ? { name: e.name } : {}),
            label: str(e.description),
            status: 'running',
            message,
            ...(at === undefined ? { received: message } : {}),
            isSpecialist: spawnMeta.isSpecialist,
            ...(spawnMeta.sliceId !== undefined ? { sliceId: spawnMeta.sliceId } : {}),
            ...(spawnMeta.assignment !== undefined ? { assignment: spawnMeta.assignment } : {}),
            ...(spawnMeta.attemptNumber !== undefined ? { attemptNumber: spawnMeta.attemptNumber } : {}),
            ...(spawnMeta.sliceMismatch !== undefined ? { sliceMismatch: spawnMeta.sliceMismatch } : {}),
            ...(spawnMeta.roleStatus !== undefined ? { roleStatus: spawnMeta.roleStatus } : {}),
          },
        ]), at)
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
    return result
  })

  on('agent.report', async ($, e, next) => {
    if (e.parentAgentId === undefined) {
      await update($, bossAgents, tracked => tracked.filter(id => id !== e.agentId))
    }

    const result = await next(e)
    const at = await optional(() => $.clock.now())
    const listing = await optional(() => $.agent.list())
    const reporting = Array.isArray(listing) ? listing.find(agent => agent.kind === 'local_agent' && agent.id === e.agentId) : undefined
    const message: AgentMessage = { dir: 'up', text: snippet(str(e.text)), ...(at === undefined ? {} : { at }) }

    let outcome: ReportPipelineOutcome | undefined
    await update($, pipeline, current => {
      outcome = recordAgentReport(current, {
        agentId: e.agentId,
        subagentType: str(e.subagentType),
        status: e.status,
        text: str(e.text),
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

    await changeNodes($, nodes => nodes.map(node => {
      if (node.id !== e.agentId) {
        return outcome ? syncNodeAttempt(node, outcome.graph) : node
      }
      const updated = outcome?.updatedAttempt
      const { sliceMismatch: _prevMismatch, ...rest } = withEffort(node, reporting)
      return {
        ...rest,
        status: e.status,
        message,
        ...(outcome?.roleStatus !== undefined ? { roleStatus: outcome.roleStatus } : {}),
        ...(updated?.sliceId !== undefined ? { sliceId: updated.sliceId } : {}),
        ...(updated?.attemptNumber !== undefined ? { attemptNumber: updated.attemptNumber } : {}),
        ...(updated?.sliceMismatch !== undefined ? { sliceMismatch: updated.sliceMismatch } : {}),
      }
    }), at)
    if (at === undefined) {
      const sender = (await read($, agentNodes)).find(node => node.id === e.agentId)
      if (sender) await deliverMessage($, sender, message)
    }
    await queueDeliveries($, flow)
    await refreshExpiry($, flow)

    $.ui.invalidate('ui.render')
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

    const nodes = await read($, agentNodes)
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
    const id: Identity = await read($, identity)
    const working: boolean = await read($, bossWorking)
    const tracked = await read($, bossAgents)
    const rootType = id.classicAgentType || id.infoAgentType || 'boss'
    const nodes = await read($, agentNodes)
    const graph = ensureGraph(await read($, pipeline))
    const latestRootMessage = await read($, rootMessage)
    const listed = await optional(() => $.agent.list())
    const live = new Map(Array.isArray(listed) ? listed.filter(agent => agent.kind === 'local_agent').map(agent => [agent.id, agent] as const) : [])
    const bossBusy = Array.isArray(listed)
      ? tracked.some(id => {
        const info = live.get(id)
        return info !== undefined && ACTIVE_AGENT_STATUSES.has(info.status)
      })
      : tracked.length > 0
    const { topLevel, children } = nodeTree(nodes)
    const colors = await roleColors($, roleCache, [rootType, ...nodes.map(node => node.type)])
    const main: { ran?: EffortValue } = await read($, mainEffort)
    const mainModel = await optional(() => $.session.model())
    const bossSet = id.classicAgentType || id.infoAgentType ? await roleEffort($, roleCache, rootType) : undefined
    const adv = ensureAdvisor(await read($, advisor))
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
      loopLines.push({ loop: m.loop, name: node ? displayName(node.name ?? node.type) : m.loop, markers: [m] })
    }
    const columns = e.props.bodyColumns
    const color = (type: string) => colors.get(type) ?? NO_AGENT_COLOR
    const now = motion ? await drawNow() : undefined
    const flash = flashes.get(e.surface) ?? new Map<string, string>()
    const view: TreeView = {
      columns,
      children,
      status: node => {
        const attempt = graph.attempts[node.id]
        if (attempt?.status === 'superseded') return 'superseded'
        const info = UNFINISHED_NODE_STATUSES.has(node.status) ? live.get(node.id) : undefined
        return info ? nodeStatus(info.status) : node.status
      },
      color,
      overlays: packetOverlays(packetRoutes(topLevel, children), overlayClock(packetFaulted, 'Client' in elements, now), color),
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
            <Text> {id.sessionTitle}</Text>
          </Box>
        ) : null}
        {renderAgentCard(elements, columns, {
          key: 'root-agent',
          name: rootType === 'boss' ? 'Boss' : displayName(rootType),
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
        })}
        {mainMarkers.length > 0 ? (
          <Box key="advisor-main">
            <Text color={markerColor} wrap="truncate-end">{markerText(mainMarkers)}</Text>
          </Box>
        ) : null}
        <Box key="tree" flexDirection="column" overflowY="scroll">
          {topLevel.map((node, index) => renderBranch(elements, view, node, 1, index === topLevel.length - 1))}
        </Box>
        {renderPipeline(elements, graph, pipelineMarkers, markerColor)}
        {loopLines.map(line => (
          <Box key={`advisor-agent-${line.loop}`}>
            <Text color={markerColor} wrap="truncate-end">
              {markerText(line.markers).replace(/^(advisor(?: x\d+)?) ·/, (_, head: string) => `${head} · agent ${line.name} ·`)}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
