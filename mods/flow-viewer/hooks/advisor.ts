import type { AdvisorMarker, AdvisorReason, AdvisorState, PipelineGraph } from '../types'
import { ACTIVE_STATUSES, parseUnfencedBlockedLines } from './pipeline'

const MARKER_CAP = 200
const REASONS: AdvisorReason[] = [
  'blocked-slice checkpoint (inferred)',
  'before-done checkpoint (inferred)',
  'unclassified',
]
const COLOR_ORDER = ['purple', 'pink', 'cyan', 'orange', 'blue', 'green', 'yellow', 'red']

export type AdvisorUse = { id: string; name: string; startedAt?: number; endedAt?: number }

export function emptyAdvisor(): AdvisorState {
  return { markers: [], requestSeq: 0, mainSpawnSeq: 0, mainDispatched: [] }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function readMarker(v: unknown): AdvisorMarker | undefined {
  if (!isRecord(v)) return undefined
  if (typeof v.id !== 'string' || typeof v.loop !== 'string' || typeof v.turnId !== 'string') return undefined
  if (typeof v.stepIndex !== 'number' || typeof v.requestSeq !== 'number') return undefined
  if (!REASONS.includes(v.reason as AdvisorReason)) return undefined
  const marker: AdvisorMarker = {
    id: v.id,
    loop: v.loop,
    turnId: v.turnId,
    stepIndex: v.stepIndex,
    requestSeq: v.requestSeq,
    reason: v.reason as AdvisorReason,
  }
  if (typeof v.startedAt === 'number') marker.startedAt = v.startedAt
  if (typeof v.endedAt === 'number') marker.endedAt = v.endedAt
  return marker
}

export function ensureAdvisor(raw: unknown): AdvisorState {
  if (!isRecord(raw)) return emptyAdvisor()
  const markers: AdvisorMarker[] = []
  if (Array.isArray(raw.markers)) {
    for (const m of raw.markers) {
      const marker = readMarker(m)
      if (marker) markers.push(marker)
    }
  }
  const state: AdvisorState = {
    markers: markers.slice(-MARKER_CAP),
    requestSeq: isNumber(raw.requestSeq) ? raw.requestSeq : 0,
    mainSpawnSeq: isNumber(raw.mainSpawnSeq) ? raw.mainSpawnSeq : 0,
    mainDispatched: Array.isArray(raw.mainDispatched)
      ? raw.mainDispatched.filter((x): x is string => typeof x === 'string')
      : [],
  }
  const r = raw.lastLeadReport
  if (
    isRecord(r) &&
    (r.subagentType === 'coding-lead' || r.subagentType === 'test-lead') &&
    typeof r.agentId === 'string' &&
    typeof r.blocked === 'boolean' &&
    typeof r.mainSpawnSeq === 'number'
  ) {
    state.lastLeadReport = {
      agentId: r.agentId,
      subagentType: r.subagentType,
      blocked: r.blocked,
      mainSpawnSeq: r.mainSpawnSeq,
    }
  }
  return state
}

export function recordMainSpawn(s: AdvisorState, subagentType: string): AdvisorState {
  return {
    ...s,
    mainSpawnSeq: s.mainSpawnSeq + 1,
    mainDispatched: s.mainDispatched.includes(subagentType) ? s.mainDispatched : [...s.mainDispatched, subagentType],
  }
}

export function recordLeadReport(
  s: AdvisorState,
  report: { agentId: string; subagentType: 'coding-lead' | 'test-lead'; text: string },
): AdvisorState {
  const blocked = parseUnfencedBlockedLines(report.text).length > 0
  const held = s.lastLeadReport
  if (held && held.blocked && held.mainSpawnSeq === s.mainSpawnSeq && held.agentId !== report.agentId && !blocked) return s
  return {
    ...s,
    lastLeadReport: {
      agentId: report.agentId,
      subagentType: report.subagentType,
      blocked,
      mainSpawnSeq: s.mainSpawnSeq,
    },
  }
}

export function restampLeadReport(s: AdvisorState, agentId: string, spawnSeq: number): AdvisorState {
  const held = s.lastLeadReport
  if (held === undefined || held.agentId !== agentId) return s
  if (s.mainSpawnSeq !== spawnSeq || held.mainSpawnSeq !== spawnSeq - 1) return s
  return { ...s, lastLeadReport: { ...held, mainSpawnSeq: s.mainSpawnSeq } }
}

export function isPersonPrompt(e: any, result: any): boolean {
  const kind = e?.origin?.kind
  if (kind !== 'composer' && kind !== 'bridge' && kind !== 'sdk') return false
  if (e.command !== undefined || e.isMeta !== undefined || e.turnId !== undefined) return false
  if (isRecord(result) && result.drop !== undefined) return false
  return true
}

export function startRequest(s: AdvisorState, finished: boolean): AdvisorState {
  return {
    ...s,
    requestSeq: s.requestSeq + 1,
    mainDispatched: finished ? [] : s.mainDispatched,
  }
}

export function swapBound(result: unknown): boolean {
  return isRecord(result) && typeof result.id === 'string' && result.id !== '' && result.skip === undefined
}

export function resetConversation(s: AdvisorState): AdvisorState {
  const { lastLeadReport: _dropped, ...rest } = s
  return {
    ...rest,
    requestSeq: s.requestSeq + 1,
    mainDispatched: [],
    markers: s.markers.filter(m => m.loop !== 'main'),
  }
}

export function advisorUses(result: unknown): AdvisorUse[] {
  if (!isRecord(result) || !Array.isArray(result.serverToolUses)) return []
  return result.serverToolUses.filter((u): u is AdvisorUse => isRecord(u) && u.name === 'advisor')
}

export function allFinished(graph: PipelineGraph, openMainAgents: string[]): boolean {
  if (openMainAgents.length > 0) return false
  if (Object.values(graph.attempts).some(a => ACTIVE_STATUSES.has(a.status))) return false
  if (Object.values(graph.roles).some(r => r.status === 'running')) return false
  return true
}

export function classifyAdvisor(input: {
  loop: string
  rootIsBoss: boolean
  advisor: AdvisorState
  graph: PipelineGraph
  openMainAgents: string[]
}): AdvisorReason {
  const { loop, rootIsBoss, advisor, graph, openMainAgents } = input
  if (loop !== 'main' || !rootIsBoss) return 'unclassified'
  const report = advisor.lastLeadReport
  if (report?.blocked && report.mainSpawnSeq === advisor.mainSpawnSeq) return 'blocked-slice checkpoint (inferred)'
  if (
    allFinished(graph, openMainAgents) &&
    ['architect', 'test-lead', 'coding-lead', 'coder'].some(t => advisor.mainDispatched.includes(t))
  ) {
    return 'before-done checkpoint (inferred)'
  }
  return 'unclassified'
}

export function addMarkers(s: AdvisorState, markers: AdvisorMarker[]): AdvisorState {
  const keyOf = (m: AdvisorMarker): string => `${m.loop}\u0000${m.id}`
  const all = [...s.markers]
  const index = new Map<string, number>()
  all.forEach((m, i) => index.set(keyOf(m), i))
  for (const m of markers) {
    const key = keyOf(m)
    const at = index.get(key)
    if (at !== undefined) {
      const stored = all[at]
      if (stored && stored.endedAt === undefined && m.endedAt !== undefined) all[at] = { ...stored, endedAt: m.endedAt }
      continue
    }
    index.set(key, all.length)
    all.push(m)
  }
  return { ...s, markers: all.slice(-MARKER_CAP) }
}

export function markerText(markers: AdvisorMarker[]): string {
  const latest = markers[markers.length - 1]
  if (!latest) return ''
  const head = markers.length === 1 ? `advisor · ${latest.reason}` : `advisor x${markers.length} · ${latest.reason}`
  return latest.endedAt === undefined ? `${head} · no result` : head
}

export function advisorColor(drawn: Iterable<string>): string {
  const taken = new Set(drawn)
  for (const c of COLOR_ORDER) {
    const full = `${c}_FOR_SUBAGENTS_ONLY`
    if (!taken.has(full)) return full
  }
  return 'warning'
}
