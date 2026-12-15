import type { AgentInfo } from 'claude-code'
import type {
  AgentNode,
  AttemptRecord,
  AttemptStatus,
  EarlyReport,
  PipelineGraph,
  PlanRecord,
  RoleRecord,
  SliceRecord,
} from '../types'

export { restampLeadReport } from './advisor'

export type ParsedTaskSubject = {
  planKey: string
  repo: string
  slug: string
  subagentType: string
  name?: string
}

export type NodeSpawnMeta = {
  isSpecialist: boolean
  sliceId?: string
  assignment?: string
  attemptNumber?: number
  sliceMismatch?: string
  roleStatus?: string
  settled?: { status: 'completed' | 'failed' | 'stopped'; roleStatus?: string; blocked: boolean }
}

export type SpawnPipelineInput = {
  agentId: string
  parentAgentId?: string
  subagentType: string
  name?: string
  description: string
  resumeAgentId?: string
}

export type ReportPipelineInput = {
  agentId: string
  parentAgentId?: string
  subagentType: string
  status: 'completed' | 'failed' | 'stopped'
  text: string
  at?: number
}

export type ReportPipelineOutcome = {
  graph: PipelineGraph
  buffered?: true
  roleStatus?: string
  updatedAttempt?: {
    agentId: string
    sliceId?: string
    attemptNumber: number
    sliceMismatch?: string
    status: AttemptStatus
  }
  supersededIds: string[]
}

const LEAD_TYPES = new Set(['coding-lead', 'test-lead'])
const CODING_SPECIALISTS = new Set(['coder'])
const TEST_SPECIALISTS = new Set(['gherkin-writer', 'parameter-tester', 'test-writer'])
const TRACKED_TOP_LEVEL_ROLES = new Set(['architect', 'coding-lead', 'test-lead', 'docs', 'Explore'])
export const ACTIVE_STATUSES = new Set<string>(['running', 'waiting', 'idle', 'pending'])

export function emptyGraph(): PipelineGraph {
  return {
    plans: {},
    planOrder: [],
    roles: {},
    roleOrder: [],
    slices: {},
    sliceOrder: [],
    attempts: {},
    pendingTasks: [],
    unresolvedSeq: 0,
    spawnSeq: 0,
    earlyReports: [],
    rev: 0,
  }
}

export function ensureGraph(raw: PipelineGraph | undefined): PipelineGraph {
  if (!raw || typeof raw !== 'object') return emptyGraph()
  return {
    plans: raw.plans ?? {},
    planOrder: Array.isArray(raw.planOrder) ? raw.planOrder : [],
    roles: raw.roles ?? {},
    roleOrder: Array.isArray(raw.roleOrder) ? raw.roleOrder : [],
    slices: raw.slices ?? {},
    sliceOrder: Array.isArray(raw.sliceOrder) ? raw.sliceOrder : [],
    attempts: raw.attempts ?? {},
    pendingTasks: Array.isArray(raw.pendingTasks) ? raw.pendingTasks : [],
    unresolvedSeq: typeof raw.unresolvedSeq === 'number' ? raw.unresolvedSeq : 0,
    spawnSeq: typeof raw.spawnSeq === 'number' ? raw.spawnSeq : 0,
    earlyReports: Array.isArray(raw.earlyReports) ? raw.earlyReports : [],
    rev: typeof raw.rev === 'number' ? raw.rev : 0,
  }
}

export function sanitizeText(text: string): string {
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b-\u200d\u2060-\u2064\ufeff]/g, '')
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim()
}

export function isLeadType(type: string): type is 'coding-lead' | 'test-lead' {
  return LEAD_TYPES.has(type)
}

export function isSpecialistForLead(parentType: string, subagentType: string): boolean {
  if (parentType === 'coding-lead') return CODING_SPECIALISTS.has(subagentType)
  if (parentType === 'test-lead') return TEST_SPECIALISTS.has(subagentType)
  return false
}

function isSpecialistType(type: string): boolean {
  return CODING_SPECIALISTS.has(type) || TEST_SPECIALISTS.has(type)
}

export function isTrackedTopLevelRole(type: string): boolean {
  return TRACKED_TOP_LEVEL_ROLES.has(type)
}

export function parseTaskSubject(subject: string): ParsedTaskSubject | undefined {
  const cleaned = subject.replace(/^\uFEFF/, '').replace(/\r/g, '').trim()
  const match = /^impl:\s*(.+)\s*\|\s*([^|]+?)\s*\|\s*([A-Za-z0-9_.-]+)(?:\s+"([^"]*)")?\s*$/.exec(cleaned)
  if (!match) return undefined

  const repo = match[1]!.trim()
  const slug = match[2]!.trim()
  const subagentType = match[3]!.trim()
  const name = match[4]?.trim()
  if (!repo || !slug || !subagentType) return undefined

  return {
    planKey: `${repo}|${slug}`,
    repo,
    slug,
    subagentType,
    ...(name ? { name } : {}),
  }
}

export function parseSlicePrefix(description: string): { sliceId: string; assignment: string } | undefined {
  const cleaned = sanitizeText(description)
  if (!cleaned) return undefined

  const match = /^([^\s:]+):(?:\s+(.*)|$)/.exec(cleaned)
  if (!match) return undefined

  const sliceId = match[1]!
  const assignment = (match[2] ?? '').trim()
  return { sliceId, assignment }
}

export function parseFirstLineStatus(subagentType: string, text: string): string | undefined {
  const rawFirst = sanitizeText((text.split('\n')[0] ?? '').replace(/^\uFEFF/, '').replace(/\r$/, ''))
  if (!rawFirst) return undefined

  if (subagentType === 'architect' && /^STATUS:\s*\S/.test(rawFirst)) return rawFirst
  if (subagentType === 'test-lead' && /^TEST-STATUS:\s*\S/.test(rawFirst)) return rawFirst
  return undefined
}

export function parseSpecialistSliceLine(text: string): string | undefined {
  const rawFirst = sanitizeText((text.split('\n')[0] ?? '').replace(/^\uFEFF/, '').replace(/\r$/, ''))
  if (!rawFirst) return undefined

  const match = /^SLICE:\s*([^\s(]+)(?:\s*\([^)]*\))?(?:\s.*)?$/.exec(rawFirst)
  return match?.[1]
}

function findClosingFence(lines: string[], startIndex: number, ch: '`' | '~', len: number): number {
  for (let j = startIndex; j < lines.length; j++) {
    const line = lines[j]!.replace(/\r$/, '')
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
    if (close) {
      const seq = close[1]!
      if (seq[0] === ch && seq.length >= len) return j
    }
  }
  return -1
}

export function parseUnfencedBlockedLines(text: string): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  const lines = text.split('\n')

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!
    if (i === 0) line = line.replace(/^\uFEFF/, '')
    line = line.replace(/\r$/, '')

    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (open) {
      const seq = open[1]!
      const ch = seq[0] as '`' | '~'
      const rest = open[2]!
      if (ch === '~' || !rest.includes('`')) {
        const closeAt = findClosingFence(lines, i + 1, ch, seq.length)
        if (closeAt >= 0) {
          i = closeAt
          continue
        }
        // Unclosed fence: treat as non-fencing so truncated reports still surface BLOCKED lines.
        continue
      }
    }

    const match = /^[ \t]*(?:[-*]\s+)?BLOCKED:[ \t]*(.+)$/.exec(sanitizeText(line))
    if (!match) continue

    const token = match[1]!.trim().match(/^([^\s,:;]+)/)?.[1]
    if (token && !seen.has(token)) {
      seen.add(token)
      found.push(token)
    }
  }

  return found
}

export function cloneGraph(raw: PipelineGraph): PipelineGraph {
  const base = ensureGraph(raw)
  const plans: Record<string, PlanRecord> = {}
  for (const [k, v] of Object.entries(base.plans)) {
    plans[k] = { ...v, roleKeys: [...v.roleKeys] }
  }
  const roles: Record<string, RoleRecord> = {}
  for (const [k, v] of Object.entries(base.roles)) {
    roles[k] = {
      ...v,
      agentIds: [...v.agentIds],
      ...(v.unmatchedBlocked ? { unmatchedBlocked: [...v.unmatchedBlocked] } : {}),
    }
  }
  const slices: Record<string, SliceRecord> = {}
  for (const [k, v] of Object.entries(base.slices)) {
    slices[k] = { ...v, attemptIds: [...v.attemptIds] }
  }
  const attempts: Record<string, AttemptRecord> = {}
  for (const [k, v] of Object.entries(base.attempts)) {
    attempts[k] = { ...v }
  }
  const earlyReports: EarlyReport[] = base.earlyReports.map(e => ({ ...e, blocked: [...(e.blocked ?? [])] }))
  return {
    plans,
    planOrder: [...base.planOrder],
    roles,
    roleOrder: [...base.roleOrder],
    slices,
    sliceOrder: [...base.sliceOrder],
    attempts,
    pendingTasks: base.pendingTasks.map(t => ({ ...t })),
    unresolvedSeq: base.unresolvedSeq,
    spawnSeq: base.spawnSeq,
    earlyReports,
    rev: base.rev,
  }
}

function nextGraph(raw: PipelineGraph): PipelineGraph {
  const graph = cloneGraph(raw)
  graph.rev += 1
  return graph
}

export function syncNodeAttempt(node: AgentNode, graph: PipelineGraph): AgentNode {
  if (node.graphRev !== undefined && node.graphRev > graph.rev) return node
  const att = graph.attempts[node.id]
  if (!att) return node
  const { sliceMismatch: _prevMismatch, ...rest } = node
  return {
    ...rest,
    ...(att.sliceId !== undefined ? { sliceId: att.sliceId } : {}),
    attemptNumber: att.number,
    ...(att.sliceMismatch !== undefined ? { sliceMismatch: att.sliceMismatch } : {}),
    graphRev: graph.rev,
  }
}

function ensurePlan(graph: PipelineGraph, repo: string, slug: string): PlanRecord {
  const key = `${repo}|${slug}`
  let plan = graph.plans[key]
  if (!plan) {
    plan = { key, repo, slug, roleKeys: [] }
    graph.plans[key] = plan
    graph.planOrder.push(key)
  }
  return plan
}

export function findRoleByAgentId(graph: PipelineGraph, agentId: string): RoleRecord | undefined {
  for (const key of graph.roleOrder) {
    const role = graph.roles[key]
    if (role && role.agentIds.includes(agentId)) return role
  }
  return undefined
}

function findSliceByAgentId(graph: PipelineGraph, agentId: string): SliceRecord | undefined {
  for (const key of graph.sliceOrder) {
    const slice = graph.slices[key]
    if (slice && slice.attemptIds.includes(agentId)) return slice
  }
  return undefined
}

function recomputeSliceAttempts(graph: PipelineGraph, slice: SliceRecord): string[] {
  slice.attemptIds.sort((a, b) => (graph.attempts[a]?.seq ?? 0) - (graph.attempts[b]?.seq ?? 0))
  const supersededIds: string[] = []
  const count = slice.attemptIds.length
  for (let i = 0; i < count; i++) {
    const id = slice.attemptIds[i]!
    const att = graph.attempts[id]
    if (!att) continue
    att.number = i + 1
    if (i < count - 1) {
      if (att.status === 'completed') {
        att.status = 'superseded'
        supersededIds.push(id)
      }
    } else if (att.status === 'superseded') {
      att.status = 'completed'
    }
  }
  return supersededIds
}

function promoteNoSlugRole(graph: PipelineGraph, oldRole: RoleRecord, planKey: string): RoleRecord {
  const targetKey = `${planKey}|${oldRole.subagentType}`
  const plan = graph.plans[planKey]!
  let targetRole = graph.roles[targetKey]

  if (!targetRole) {
    targetRole = {
      key: targetKey,
      planKey,
      subagentType: oldRole.subagentType,
      agentIds: [...oldRole.agentIds],
      ...(oldRole.latestName !== undefined ? { latestName: oldRole.latestName } : {}),
      ...(oldRole.statusText !== undefined ? { statusText: oldRole.statusText } : {}),
      ...(oldRole.status !== undefined ? { status: oldRole.status } : {}),
      ...(oldRole.unmatchedBlocked ? { unmatchedBlocked: [...oldRole.unmatchedBlocked] } : {}),
    }
    graph.roles[targetKey] = targetRole
    const oldIdx = graph.roleOrder.indexOf(oldRole.key)
    if (oldIdx >= 0) graph.roleOrder[oldIdx] = targetKey
    else graph.roleOrder.push(targetKey)
  } else {
    for (const id of oldRole.agentIds) {
      if (!targetRole.agentIds.includes(id)) targetRole.agentIds.push(id)
    }
    if (oldRole.latestName !== undefined) targetRole.latestName = oldRole.latestName
    if (oldRole.status !== undefined) targetRole.status = oldRole.status
    if (oldRole.statusText !== undefined) {
      targetRole.statusText = oldRole.statusText
    } else if (oldRole.status === 'running') {
      delete targetRole.statusText
    }
    if (oldRole.unmatchedBlocked?.length) {
      const merged = targetRole.unmatchedBlocked ?? []
      for (const token of oldRole.unmatchedBlocked) {
        if (!merged.includes(token)) merged.push(token)
      }
      targetRole.unmatchedBlocked = merged
    }
    graph.roleOrder = graph.roleOrder.filter(k => k !== oldRole.key)
  }

  delete graph.roles[oldRole.key]
  if (!plan.roleKeys.includes(targetKey)) plan.roleKeys.push(targetKey)

  for (const sliceKey of [...graph.sliceOrder]) {
    const slice = graph.slices[sliceKey]
    if (!slice || slice.roleKey !== oldRole.key) continue

    const suffix = slice.id !== undefined ? slice.id : `?:${slice.attemptIds[0] ?? sliceKey}`
    const newSliceKey = `${targetKey}|${suffix}`
    const existingTargetSlice = graph.slices[newSliceKey]

    if (!existingTargetSlice) {
      slice.key = newSliceKey
      slice.roleKey = targetKey
      slice.planKey = planKey
      graph.slices[newSliceKey] = slice
      const sIdx = graph.sliceOrder.indexOf(sliceKey)
      if (sIdx >= 0) graph.sliceOrder[sIdx] = newSliceKey
    } else {
      const hasActive = slice.attemptIds.some(aid => {
        const status = graph.attempts[aid]?.status
        return status !== undefined && ACTIVE_STATUSES.has(status)
      })
      for (const aid of slice.attemptIds) {
        if (!existingTargetSlice.attemptIds.includes(aid)) existingTargetSlice.attemptIds.push(aid)
      }
      if (slice.blocked) {
        existingTargetSlice.blocked = true
      } else if (hasActive) {
        existingTargetSlice.blocked = false
      }
      recomputeSliceAttempts(graph, existingTargetSlice)
      graph.sliceOrder = graph.sliceOrder.filter(k => k !== sliceKey)
    }
    delete graph.slices[sliceKey]
  }

  return targetRole
}

function attachLeadToGraph(
  graph: PipelineGraph,
  agentId: string,
  subagentType: 'coding-lead' | 'test-lead',
  name: string | undefined,
  status: 'running' | 'completed' | 'failed' | 'stopped',
): RoleRecord {
  const pending =
    graph.pendingTasks.find(t => !t.assignedAgentId && t.subagentType === subagentType && t.name !== undefined && t.name === name)
    ?? graph.pendingTasks.find(t => !t.assignedAgentId && t.subagentType === subagentType && t.name === undefined)

  if (pending) {
    pending.assignedAgentId = agentId
    ensurePlan(graph, pending.repo, pending.slug)
    const plan = graph.plans[pending.planKey]!
    const roleKey = `${pending.planKey}|${subagentType}`
    let role = graph.roles[roleKey]
    if (!role) {
      role = {
        key: roleKey,
        planKey: pending.planKey,
        subagentType,
        agentIds: [agentId],
        ...(name !== undefined ? { latestName: name } : {}),
        status,
      }
      graph.roles[roleKey] = role
      graph.roleOrder.push(roleKey)
    } else {
      if (!role.agentIds.includes(agentId)) role.agentIds.push(agentId)
      if (name !== undefined) role.latestName = name
      role.status = status
      delete role.statusText
      delete role.reported
      if (status === 'running') {
        delete role.unmatchedBlocked
        for (const sliceKey of graph.sliceOrder) {
          const slice = graph.slices[sliceKey]
          if (slice && slice.roleKey === roleKey) slice.blocked = false
        }
      }
    }
    if (!plan.roleKeys.includes(roleKey)) plan.roleKeys.push(roleKey)
    return role
  }

  graph.unresolvedSeq += 1
  const roleKey = `main|${subagentType}#${graph.unresolvedSeq}`
  const role: RoleRecord = {
    key: roleKey,
    planKey: 'main',
    subagentType,
    noSlug: true,
    agentIds: [agentId],
    ...(name !== undefined ? { latestName: name } : {}),
    status,
  }
  graph.roles[roleKey] = role
  graph.roleOrder.push(roleKey)
  return role
}

function attachTrackedRoleToGraph(
  graph: PipelineGraph,
  agentId: string,
  subagentType: string,
  name: string | undefined,
  status: 'running' | 'completed' | 'failed' | 'stopped',
): RoleRecord {
  const roleKey = `main|${subagentType}`
  let role = graph.roles[roleKey]
  if (!role) {
    role = {
      key: roleKey,
      planKey: 'main',
      subagentType,
      agentIds: [agentId],
      ...(name !== undefined ? { latestName: name } : {}),
      status,
    }
    graph.roles[roleKey] = role
    graph.roleOrder.push(roleKey)
  } else {
    if (!role.agentIds.includes(agentId)) role.agentIds.push(agentId)
    if (name !== undefined) role.latestName = name
    role.status = status
    delete role.statusText
  }
  return role
}

function attachSpecialistAttempt(
  graph: PipelineGraph,
  parentRole: RoleRecord,
  input: {
    agentId: string
    subagentType: string
    name?: string
    description: string
    status: AttemptStatus
  },
): NodeSpawnMeta {
  const parsed = parseSlicePrefix(input.description)
  const dispatchSliceId = parsed?.sliceId
  const assignment = parsed ? parsed.assignment : sanitizeText(input.description)
  const sliceKey = dispatchSliceId !== undefined
    ? `${parentRole.key}|${dispatchSliceId}`
    : `${parentRole.key}|?:${input.agentId}`

  let slice = graph.slices[sliceKey]
  if (!slice) {
    slice = {
      key: sliceKey,
      ...(dispatchSliceId !== undefined ? { id: dispatchSliceId } : {}),
      roleKey: parentRole.key,
      planKey: parentRole.planKey,
      leadType: parentRole.subagentType as 'coding-lead' | 'test-lead',
      blocked: false,
      attemptIds: [],
    }
    graph.slices[sliceKey] = slice
    graph.sliceOrder.push(sliceKey)
  } else if (ACTIVE_STATUSES.has(input.status)) {
    slice.blocked = false
  }

  if (!slice.attemptIds.includes(input.agentId)) {
    slice.attemptIds.push(input.agentId)
  }

  const seq = graph.attempts[input.agentId]?.seq ?? ++graph.spawnSeq
  graph.attempts[input.agentId] = {
    agentId: input.agentId,
    seq,
    number: slice.attemptIds.length,
    subagentType: input.subagentType,
    ...(input.name !== undefined ? { name: input.name } : {}),
    description: input.description,
    assignment,
    ...(dispatchSliceId !== undefined ? { dispatchSliceId, sliceId: dispatchSliceId } : {}),
    status: input.status,
    runs: 1,
  }

  recomputeSliceAttempts(graph, slice)

  return {
    isSpecialist: true,
    ...(dispatchSliceId !== undefined ? { sliceId: dispatchSliceId } : {}),
    assignment,
    attemptNumber: graph.attempts[input.agentId]!.number,
  }
}

export function recordTaskCreate(raw: PipelineGraph, subject: string): PipelineGraph {
  const parsed = parseTaskSubject(subject)
  if (!parsed) return ensureGraph(raw)

  const graph = nextGraph(raw)
  if (isLeadType(parsed.subagentType)) ensurePlan(graph, parsed.repo, parsed.slug)

  // Check if a matching no-slug role was already spawned before TaskCreate (prefer exact name match)
  let matchedNoSlug: RoleRecord | undefined
  for (let i = graph.roleOrder.length - 1; i >= 0; i--) {
    const role = graph.roles[graph.roleOrder[i]!]
    if (!role || !role.noSlug || role.subagentType !== parsed.subagentType) continue
    if (role.status !== undefined && role.status !== 'running') continue
    if (parsed.name && role.latestName === parsed.name) {
      matchedNoSlug = role
      break
    }
  }
  if (!matchedNoSlug) {
    for (let i = graph.roleOrder.length - 1; i >= 0; i--) {
      const role = graph.roles[graph.roleOrder[i]!]
      if (!role || !role.noSlug || role.subagentType !== parsed.subagentType) continue
      if (role.status !== undefined && role.status !== 'running') continue
      if (parsed.name && role.latestName && role.latestName !== parsed.name) continue
      matchedNoSlug = role
      break
    }
  }

  if (matchedNoSlug) {
    promoteNoSlugRole(graph, matchedNoSlug, parsed.planKey)
    graph.pendingTasks.push({
      ...parsed,
      assignedAgentId: matchedNoSlug.agentIds[matchedNoSlug.agentIds.length - 1],
    })
  } else {
    graph.pendingTasks.push({ ...parsed })
  }

  return graph
}

const EARLY_REPORT_LIMIT = 16
const EARLY_FIRST_LINE_LIMIT = 256
const EARLY_BLOCKED_LIMIT = 32

type ParsedReport = {
  status: 'completed' | 'failed' | 'stopped'
  firstLine: string
  blocked: string[]
  sliceLine?: string
}

type AppliedReport = {
  roleStatus?: string
  updatedAttempt?: ReportPipelineOutcome['updatedAttempt']
  supersededIds: string[]
}

function parseReportText(status: ParsedReport['status'], text: string): ParsedReport {
  const firstLine = (text.split('\n')[0] ?? '').replace(/^\uFEFF/, '').replace(/\r$/, '').trim()
  const sliceLine = parseSpecialistSliceLine(text)
  return {
    status,
    firstLine,
    blocked: parseUnfencedBlockedLines(text),
    ...(sliceLine !== undefined ? { sliceLine } : {}),
  }
}

function settledFromGraph(graph: PipelineGraph, agentId: string): NodeSpawnMeta['settled'] {
  const att = graph.attempts[agentId]
  if (att) {
    const status = att.status === 'superseded' ? 'completed' : att.status
    if (status !== 'completed' && status !== 'failed' && status !== 'stopped') return undefined
    return { status, blocked: findSliceByAgentId(graph, agentId)?.blocked ?? false }
  }

  const role = findRoleByAgentId(graph, agentId)
  if (!role || role.agentIds[role.agentIds.length - 1] !== agentId) return undefined
  const status = role.status
  if (status !== 'completed' && status !== 'failed' && status !== 'stopped') return undefined
  const blocked = (role.unmatchedBlocked?.length ?? 0) > 0
    || graph.sliceOrder.some(k => {
      const slice = graph.slices[k]
      return slice !== undefined && slice.roleKey === role.key && slice.blocked
    })
  return { status, ...(role.statusText !== undefined ? { roleStatus: role.statusText } : {}), blocked }
}

export function recordAgentSpawn(raw: PipelineGraph, input: SpawnPipelineInput): { graph: PipelineGraph; nodeMeta: NodeSpawnMeta } {
  const graph = nextGraph(raw)

  const takeEarly = (agentId: string, subagentType?: string): EarlyReport | undefined => {
    const idx = graph.earlyReports.findIndex(e => e.agentId === agentId && (subagentType === undefined || e.subagentType === subagentType))
    if (idx < 0) return undefined
    return graph.earlyReports.splice(idx, 1)[0]
  }

  if (input.resumeAgentId !== undefined) {
    const existingAttempt = graph.attempts[input.resumeAgentId]
    if (existingAttempt) {
      const early = takeEarly(input.resumeAgentId)
      existingAttempt.runs += 1
      const resumedSlice = findSliceByAgentId(graph, input.resumeAgentId)
      if (resumedSlice) resumedSlice.blocked = false
      if (early?.forResume) {
        applyReport(graph, input.resumeAgentId, early)
        return {
          graph,
          nodeMeta: {
            isSpecialist: true,
            sliceId: existingAttempt.sliceId,
            assignment: existingAttempt.assignment,
            attemptNumber: existingAttempt.number,
            sliceMismatch: existingAttempt.sliceMismatch,
            settled: { status: early.status, blocked: early.blocked.length > 0 },
          },
        }
      }
      existingAttempt.status = 'running'
      delete existingAttempt.reported
      return {
        graph,
        nodeMeta: {
          isSpecialist: true,
          sliceId: existingAttempt.sliceId,
          assignment: existingAttempt.assignment,
          attemptNumber: existingAttempt.number,
          sliceMismatch: existingAttempt.sliceMismatch,
        },
      }
    }

    const existingRole = findRoleByAgentId(graph, input.resumeAgentId)
    if (existingRole) {
      const early = takeEarly(input.resumeAgentId)
      delete existingRole.statusText
      delete existingRole.unmatchedBlocked
      if (isLeadType(existingRole.subagentType)) {
        for (const k of graph.sliceOrder) {
          const slice = graph.slices[k]
          if (slice && slice.roleKey === existingRole.key) slice.blocked = false
        }
      }
      if (early?.forResume) {
        const applied = applyReport(graph, input.resumeAgentId, early)
        return {
          graph,
          nodeMeta: {
            isSpecialist: false,
            ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
            settled: {
              status: early.status,
              ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
              blocked: early.blocked.length > 0,
            },
          },
        }
      }
      existingRole.status = 'running'
      delete existingRole.reported
      return { graph, nodeMeta: { isSpecialist: false } }
    }
  }

  // Already known (a listing reconcile or an earlier spawn put it in): do not attach it again
  const knownAttempt = graph.attempts[input.agentId]
  const knownRole = knownAttempt ? undefined : findRoleByAgentId(graph, input.agentId)
  if (knownAttempt || knownRole) {
    const early = takeEarly(input.agentId, input.subagentType)
    if (knownRole && input.name !== undefined) knownRole.latestName = input.name
    if (early) applyReport(graph, input.agentId, early)
    const settled = settledFromGraph(graph, input.agentId)
    const nodeMeta: NodeSpawnMeta = knownAttempt
      ? {
          isSpecialist: true,
          sliceId: knownAttempt.sliceId,
          assignment: knownAttempt.assignment,
          attemptNumber: knownAttempt.number,
          sliceMismatch: knownAttempt.sliceMismatch,
        }
      : { isSpecialist: false }
    return { graph, nodeMeta: settled ? { ...nodeMeta, settled } : nodeMeta }
  }

  const finish = (nodeMeta: NodeSpawnMeta, early: EarlyReport | undefined): { graph: PipelineGraph; nodeMeta: NodeSpawnMeta } => {
    if (!early) return { graph, nodeMeta }
    const applied = applyReport(graph, input.agentId, early)
    const settled = {
      status: early.status,
      ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
      blocked: early.blocked.length > 0,
    }
    return {
      graph,
      nodeMeta: {
        ...nodeMeta,
        ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
        settled,
      },
    }
  }

  // Top-level spawn
  if (input.parentAgentId === undefined) {
    const early = takeEarly(input.agentId, input.subagentType)
    if (isLeadType(input.subagentType)) {
      attachLeadToGraph(graph, input.agentId, input.subagentType, input.name, 'running')
    } else if (isTrackedTopLevelRole(input.subagentType)) {
      attachTrackedRoleToGraph(graph, input.agentId, input.subagentType, input.name, 'running')
    }

    return finish({ isSpecialist: false }, early)
  }

  // Child spawn
  const parentRole = findRoleByAgentId(graph, input.parentAgentId)
  if (!parentRole) {
    return { graph, nodeMeta: { isSpecialist: false } }
  }
  if (!isSpecialistForLead(parentRole.subagentType, input.subagentType)) {
    takeEarly(input.agentId)
    return { graph, nodeMeta: { isSpecialist: false } }
  }

  const early = takeEarly(input.agentId, input.subagentType)
  const nodeMeta = attachSpecialistAttempt(graph, parentRole, {
    agentId: input.agentId,
    subagentType: input.subagentType,
    ...(input.name !== undefined ? { name: input.name } : {}),
    description: input.description,
    status: 'running',
  })
  return finish(nodeMeta, early)
}

function applyReport(graph: PipelineGraph, agentId: string, parsed: ParsedReport): AppliedReport {
  const supersededIds: string[] = []
  let roleStatus: string | undefined
  let updatedAttempt: ReportPipelineOutcome['updatedAttempt']

  const att = graph.attempts[agentId]
  if (att) {
    att.status = parsed.status
    att.reported = true
    const oldSlice = findSliceByAgentId(graph, agentId)
    const reportSliceId = parsed.sliceLine

    if (oldSlice && reportSliceId !== undefined && reportSliceId !== att.sliceId) {
      const mismatch = att.dispatchSliceId !== undefined && reportSliceId !== att.dispatchSliceId
        ? att.dispatchSliceId
        : undefined
      if (mismatch !== undefined) att.sliceMismatch = mismatch
      else delete att.sliceMismatch
      att.sliceId = reportSliceId

      oldSlice.attemptIds = oldSlice.attemptIds.filter(id => id !== agentId)
      if (oldSlice.attemptIds.length === 0) {
        delete graph.slices[oldSlice.key]
        graph.sliceOrder = graph.sliceOrder.filter(k => k !== oldSlice.key)
      } else {
        supersededIds.push(...recomputeSliceAttempts(graph, oldSlice))
      }

      const targetSliceKey = `${oldSlice.roleKey}|${reportSliceId}`
      let targetSlice = graph.slices[targetSliceKey]
      if (!targetSlice) {
        targetSlice = {
          key: targetSliceKey,
          id: reportSliceId,
          roleKey: oldSlice.roleKey,
          planKey: oldSlice.planKey,
          leadType: oldSlice.leadType,
          blocked: false,
          attemptIds: [],
        }
        graph.slices[targetSliceKey] = targetSlice
        graph.sliceOrder.push(targetSliceKey)
      }
      if (!targetSlice.attemptIds.includes(agentId)) {
        targetSlice.attemptIds.push(agentId)
      }
      supersededIds.push(...recomputeSliceAttempts(graph, targetSlice))
    } else if (oldSlice) {
      supersededIds.push(...recomputeSliceAttempts(graph, oldSlice))
    }

    updatedAttempt = {
      agentId: att.agentId,
      ...(att.sliceId !== undefined ? { sliceId: att.sliceId } : {}),
      attemptNumber: att.number,
      ...(att.sliceMismatch !== undefined ? { sliceMismatch: att.sliceMismatch } : {}),
      status: att.status,
    }
  }

  const role = findRoleByAgentId(graph, agentId)
  if (role) {
    role.status = parsed.status
    role.reported = true
    const firstLine = parseFirstLineStatus(role.subagentType, parsed.firstLine)
    if (firstLine !== undefined) {
      role.statusText = firstLine
      roleStatus = firstLine
    }

    if (isLeadType(role.subagentType)) {
      delete role.unmatchedBlocked
      const unmatched: string[] = []
      for (const token of parsed.blocked) {
        const matchingSlice = graph.sliceOrder
          .map(k => graph.slices[k])
          .find(s => s && s.roleKey === role.key && s.id === token)
        if (matchingSlice) {
          matchingSlice.blocked = true
        } else if (!unmatched.includes(token)) {
          unmatched.push(token)
        }
      }
      if (unmatched.length) role.unmatchedBlocked = unmatched
    }
  }

  return {
    ...(roleStatus !== undefined ? { roleStatus } : {}),
    ...(updatedAttempt !== undefined ? { updatedAttempt } : {}),
    supersededIds,
  }
}

function isTrackedReporter(graph: PipelineGraph, input: ReportPipelineInput): boolean {
  if (input.parentAgentId === undefined) {
    return isLeadType(input.subagentType) || isTrackedTopLevelRole(input.subagentType)
  }
  const parentRole = findRoleByAgentId(graph, input.parentAgentId)
  if (parentRole === undefined) {
    return !graph.attempts[input.parentAgentId] && isSpecialistType(input.subagentType)
  }
  return isLeadType(parentRole.subagentType)
    && isSpecialistForLead(parentRole.subagentType, input.subagentType)
}

function bufferEarlyReport(graph: PipelineGraph, input: ReportPipelineInput, parsed: ParsedReport, forResume?: true): void {
  graph.earlyReports = graph.earlyReports.filter(e => e.agentId !== input.agentId)
  graph.earlyReports.push({
    agentId: input.agentId,
    subagentType: input.subagentType,
    ...(input.parentAgentId !== undefined ? { parentAgentId: input.parentAgentId } : {}),
    status: parsed.status,
    firstLine: parsed.firstLine.slice(0, EARLY_FIRST_LINE_LIMIT),
    blocked: parsed.blocked.slice(0, EARLY_BLOCKED_LIMIT),
    ...(parsed.sliceLine !== undefined ? { sliceLine: parsed.sliceLine } : {}),
    ...(input.at !== undefined ? { at: input.at } : {}),
    ...(forResume ? { forResume: true } : {}),
  })
  while (graph.earlyReports.length > EARLY_REPORT_LIMIT) graph.earlyReports.shift()
}

export function recordAgentReport(raw: PipelineGraph, input: ReportPipelineInput): ReportPipelineOutcome {
  const graph = nextGraph(raw)
  const parsed = parseReportText(input.status, input.text)

  const existingAttempt = graph.attempts[input.agentId]
  const existingRole = findRoleByAgentId(graph, input.agentId)
  if (!existingAttempt && !existingRole) {
    if (!isTrackedReporter(graph, input)) return { graph, supersededIds: [] }

    if (input.parentAgentId === undefined && graph.earlyReports.some(e => e.agentId === input.agentId)) {
      if (isLeadType(input.subagentType)) {
        attachLeadToGraph(graph, input.agentId, input.subagentType, undefined, parsed.status)
      } else if (isTrackedTopLevelRole(input.subagentType)) {
        attachTrackedRoleToGraph(graph, input.agentId, input.subagentType, undefined, parsed.status)
      }
      const applied = applyReport(graph, input.agentId, parsed)
      bufferEarlyReport(graph, input, parsed, true)
      return {
        graph,
        buffered: true,
        ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
        supersededIds: [],
      }
    }

    bufferEarlyReport(graph, input, parsed)
    return { graph, buffered: true, supersededIds: [] }
  }

  const alreadyReported = (existingAttempt !== undefined && existingAttempt.reported === true)
    || (existingRole !== undefined && existingRole.reported === true)
  const applied = applyReport(graph, input.agentId, parsed)
  if (alreadyReported) {
    bufferEarlyReport(graph, input, parsed, true)
  }
  return {
    graph,
    ...(applied.roleStatus !== undefined ? { roleStatus: applied.roleStatus } : {}),
    ...(applied.updatedAttempt !== undefined ? { updatedAttempt: applied.updatedAttempt } : {}),
    supersededIds: [...new Set(applied.supersededIds)],
  }
}

export function mapListedStatus(status: string): AgentNode['status'] {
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

function mapRoleListedStatus(status: string): 'running' | 'completed' | 'failed' | 'stopped' {
  const mapped = mapListedStatus(status)
  return mapped === 'completed' || mapped === 'failed' || mapped === 'stopped' ? mapped : 'running'
}

export function reconcileGraphWithList(raw: PipelineGraph, listed: AgentInfo[]): PipelineGraph {
  const graph = nextGraph(raw)
  const local = listed
    .filter(agent => agent.kind === 'local_agent')
    .sort((a, b) => a.startTime - b.startTime)
  const byId = new Map(local.map(agent => [agent.id, agent] as const))
  const listedIds = new Set(listed.map(agent => agent.id))
  graph.earlyReports = graph.earlyReports.filter(e => listedIds.has(e.agentId))

  // Pass 1: Ensure top-level tracked roles exist and update status
  for (const agent of local) {
    if (agent.parentId !== undefined) continue
    if (!isTrackedTopLevelRole(agent.type)) continue

    const existingRole = findRoleByAgentId(graph, agent.id)
    if (!existingRole) {
      const mappedStatus = mapRoleListedStatus(agent.status)
      if (isLeadType(agent.type)) {
        attachLeadToGraph(graph, agent.id, agent.type, agent.name, mappedStatus)
      } else {
        attachTrackedRoleToGraph(graph, agent.id, agent.type, agent.name, mappedStatus)
      }
    } else if (existingRole.agentIds[existingRole.agentIds.length - 1] === agent.id) {
      if (existingRole.status === 'running' || existingRole.status === undefined) {
        const mapped = mapRoleListedStatus(agent.status)
        if (mapped !== 'running') existingRole.status = mapped
      }
    }
  }

  // Pass 2: Ensure specialist children of tracked leads exist in the graph
  for (const agent of local) {
    if (agent.parentId === undefined) continue
    const parentRole = findRoleByAgentId(graph, agent.parentId)
    if (!parentRole || !isSpecialistForLead(parentRole.subagentType, agent.type)) continue

    if (!graph.attempts[agent.id]) {
      attachSpecialistAttempt(graph, parentRole, {
        agentId: agent.id,
        subagentType: agent.type,
        ...(agent.name !== undefined ? { name: agent.name } : {}),
        description: agent.description,
        status: mapListedStatus(agent.status),
      })
      const earlyIndex = graph.earlyReports.findIndex(e => e.agentId === agent.id && e.subagentType === agent.type)
      if (earlyIndex >= 0) {
        const [early] = graph.earlyReports.splice(earlyIndex, 1)
        if (early) applyReport(graph, agent.id, early)
      }
    }
  }

  // Pass 2b: a role whose latest agent left the listing without a report is stopped
  for (const key of graph.roleOrder) {
    const role = graph.roles[key]
    if (!role || (role.status !== undefined && role.status !== 'running')) continue
    const latest = role.agentIds[role.agentIds.length - 1]
    if (latest === undefined || byId.has(latest)) continue
    role.status = 'stopped'
    delete role.statusText
  }

  // Pass 3: Reconcile existing active attempts with live listing
  for (const sliceKey of graph.sliceOrder) {
    const slice = graph.slices[sliceKey]
    if (!slice) continue
    for (const id of slice.attemptIds) {
      const att = graph.attempts[id]
      if (!att || !ACTIVE_STATUSES.has(att.status)) continue
      const info = byId.get(id)
      att.status = info ? mapListedStatus(info.status) : 'stopped'
    }
    recomputeSliceAttempts(graph, slice)
  }

  return graph
}

export function sliceStatus(slice: SliceRecord, attempts: Record<string, AttemptRecord>, role?: RoleRecord): string {
  if (slice.blocked) return 'BLOCKED'

  const list = slice.attemptIds.map(id => attempts[id]).filter((a): a is AttemptRecord => a !== undefined)
  const anyActive = list.some(a => ACTIVE_STATUSES.has(a.status))

  if (role?.status === 'completed' && !anyActive) return 'done'
  if (list.length > 1) {
    if (anyActive) return `retried x${list.length}`
    if (list[list.length - 1]?.status === 'completed') return 'done'
    return `retried x${list.length}`
  }
  if (anyActive) return 'running'
  if (list.some(a => a.status === 'completed')) return 'done'
  return list[list.length - 1]?.status ?? 'running'
}

const HIDDEN_ATTEMPT_STATUSES = new Set<string>(['completed', 'superseded'])
const PASSING_FIRST_LINE = /^(?:STATUS:\s*DESIGN|TEST-STATUS:\s*READY)(?:\s|$)/

export function attemptShown(att: AttemptRecord, slice: SliceRecord, marked: ReadonlySet<string>): boolean {
  return slice.blocked || marked.has(att.agentId) || !HIDDEN_ATTEMPT_STATUSES.has(att.status)
}

export function sliceShown(slice: SliceRecord, attempts: Record<string, AttemptRecord>, role: RoleRecord | undefined, marked: ReadonlySet<string>): boolean {
  if (slice.blocked) return true
  const list = slice.attemptIds.map(id => attempts[id]).filter((a): a is AttemptRecord => a !== undefined)
  if (list.some(a => marked.has(a.agentId) || ACTIVE_STATUSES.has(a.status))) return true
  return sliceStatus(slice, attempts, role) !== 'done'
}

// the caller computes sliceAnswers from the role's slices
export function roleShown(role: RoleRecord, sliceAnswers: boolean[], marked: ReadonlySet<string>): boolean {
  if (role.status !== 'completed') return true
  if (role.unmatchedBlocked?.length) return true
  if (role.agentIds.some(id => marked.has(id))) return true
  if (role.statusText !== undefined && !PASSING_FIRST_LINE.test(role.statusText)) return true
  return sliceAnswers.some(Boolean)
}

export function rolesSliceAnswers(role: RoleRecord, graph: PipelineGraph, marked: ReadonlySet<string>): boolean[] {
  return graph.sliceOrder
    .map(k => graph.slices[k])
    .filter((s): s is SliceRecord => s !== undefined && s.roleKey === role.key)
    .map(s => sliceShown(s, graph.attempts, role, marked))
}

export function planShown(plan: PlanRecord, graph: PipelineGraph, marked: ReadonlySet<string>): boolean {
  if (plan.roleKeys.length === 0) return true
  return plan.roleKeys.some(k => { const r = graph.roles[k]; return r !== undefined && roleShown(r, rolesSliceAnswers(r, graph, marked), marked) })
}

const FINISHED_PLAN_KEEP = 4
const FINISHED_MAIN_ROLE_KEEP = 4
const ROLE_AGENT_ID_KEEP = 16
const SETTLED_TASK_KEEP = 16

export function pruneGraph(raw: PipelineGraph, marked: ReadonlySet<string>): PipelineGraph {
  const isLive = (t: PipelineGraph['pendingTasks'][number]): boolean => !t.assignedAgentId && isLeadType(t.subagentType)
  const livePlans = new Set(raw.pendingTasks.filter(isLive).map(t => t.planKey))

  const planCandidates = raw.planOrder.filter(k => {
    const plan = raw.plans[k]
    return plan !== undefined && plan.roleKeys.length > 0 && !livePlans.has(k) && !planShown(plan, raw, marked)
  })
  const plansOut = new Set(planCandidates.slice(0, Math.max(0, planCandidates.length - FINISHED_PLAN_KEEP)))

  const mainCandidates = raw.roleOrder.filter(k => {
    const role = raw.roles[k]
    return role !== undefined
      && role.planKey === 'main'
      && role.noSlug === true
      && !roleShown(role, rolesSliceAnswers(role, raw, marked), marked)
  })
  const rolesOut = new Set(mainCandidates.slice(0, Math.max(0, mainCandidates.length - FINISHED_MAIN_ROLE_KEEP)))
  for (const k of plansOut) for (const roleKey of raw.plans[k]!.roleKeys) rolesOut.add(roleKey)

  const trimmedRoles = Object.values(raw.roles).filter(
    r => !rolesOut.has(r.key) && r.agentIds.length > ROLE_AGENT_ID_KEEP,
  )

  const settled = raw.pendingTasks.filter(t => !isLive(t) && !plansOut.has(t.planKey))
  const settledDrop = Math.max(0, settled.length - SETTLED_TASK_KEEP)

  if (plansOut.size === 0 && rolesOut.size === 0 && trimmedRoles.length === 0 && settledDrop === 0) return raw

  const graph = cloneGraph(raw)

  for (const k of plansOut) delete graph.plans[k]
  graph.planOrder = graph.planOrder.filter(k => !plansOut.has(k))
  for (const k of rolesOut) delete graph.roles[k]
  graph.roleOrder = graph.roleOrder.filter(k => !rolesOut.has(k))
  for (const k of Object.keys(graph.slices)) {
    const slice = graph.slices[k]!
    if (!rolesOut.has(slice.roleKey)) continue
    for (const id of slice.attemptIds) delete graph.attempts[id]
    delete graph.slices[k]
  }
  graph.sliceOrder = graph.sliceOrder.filter(k => graph.slices[k] !== undefined)

  for (const r of trimmedRoles) {
    const role = graph.roles[r.key]!
    const len = role.agentIds.length
    role.agentIds = role.agentIds.filter((id, i) => i >= len - ROLE_AGENT_ID_KEEP || marked.has(id))
  }

  const tasks = graph.pendingTasks.filter(t => !plansOut.has(t.planKey))
  const keepSettled = new Set(tasks.filter(t => !isLive(t)).slice(-SETTLED_TASK_KEEP))
  graph.pendingTasks = tasks.filter(t => isLive(t) || keepSettled.has(t))

  return graph
}

export function hasPipelineData(raw: PipelineGraph | undefined): boolean {
  const graph = ensureGraph(raw)
  if (graph.planOrder.length > 0 || graph.sliceOrder.length > 0) return true

  return graph.roleOrder.some(k => {
    const role = graph.roles[k]
    return role !== undefined && (role.subagentType === 'architect' || isLeadType(role.subagentType))
  })
}

export function specialistMetaFromList(info: AgentInfo, allAgents: AgentInfo[], previousNodes: AgentNode[]): {
  isSpecialist: boolean
  sliceId?: string
  assignment?: string
} {
  if (!info.parentId) return { isSpecialist: false }

  const parentListed = allAgents.find(a => a.id === info.parentId)
  const parentPrev = previousNodes.find(n => n.id === info.parentId)
  const parentType = parentListed?.type ?? parentPrev?.type
  if (!parentType || !isSpecialistForLead(parentType, info.type)) return { isSpecialist: false }

  const parsed = parseSlicePrefix(info.description)
  return {
    isSpecialist: true,
    ...(parsed ? { sliceId: parsed.sliceId, assignment: parsed.assignment } : { assignment: sanitizeText(info.description) }),
  }
}
