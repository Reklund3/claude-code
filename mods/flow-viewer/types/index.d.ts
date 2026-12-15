export type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

export type AgentMessage = { dir: 'down' | 'up'; text: string; at?: number; seq?: number }

export type AttemptStatus = 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'stopped' | 'superseded'

export type AttemptRecord = {
  agentId: string
  seq: number
  number: number
  subagentType: string
  name?: string
  description: string
  assignment: string
  dispatchSliceId?: string
  sliceId?: string
  sliceMismatch?: string
  status: AttemptStatus
  runs: number
  reported?: true
}

export type SliceRecord = {
  key: string
  id?: string
  roleKey: string
  planKey: string
  leadType: 'coding-lead' | 'test-lead'
  blocked: boolean
  attemptIds: string[]
}

export type RoleRecord = {
  key: string
  planKey: string
  subagentType: string
  noSlug?: boolean
  agentIds: string[]
  latestName?: string
  statusText?: string
  status?: 'running' | 'completed' | 'failed' | 'stopped'
  unmatchedBlocked?: string[]
  reported?: true
}

export type PlanRecord = {
  key: string
  repo: string
  slug: string
  roleKeys: string[]
}

export type PendingTaskSlug = {
  planKey: string
  repo: string
  slug: string
  subagentType: string
  name?: string
  assignedAgentId?: string
}

export type EarlyReport = {
  agentId: string
  subagentType: string
  parentAgentId?: string
  status: 'completed' | 'failed' | 'stopped'
  // At most 256 chars.
  firstLine: string
  // At most 32 tokens.
  blocked: string[]
  sliceLine?: string
  at?: number
  forResume?: true
}

export type PipelineGraph = {
  plans: Record<string, PlanRecord>
  planOrder: string[]
  roles: Record<string, RoleRecord>
  roleOrder: string[]
  slices: Record<string, SliceRecord>
  sliceOrder: string[]
  attempts: Record<string, AttemptRecord>
  pendingTasks: PendingTaskSlug[]
  unresolvedSeq: number
  spawnSeq: number
  // Oldest first; at most 16.
  earlyReports: EarlyReport[]
  rev: number
}

export type EffortValue = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | number

export type AgentNode = {
  id: string
  parentId?: string
  type: string
  name?: string
  label: string
  status: 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'stopped'
  message?: AgentMessage
  received?: AgentMessage
  finishedAt?: number
  sliceId?: string
  assignment?: string
  isSpecialist?: boolean
  attemptNumber?: number
  sliceMismatch?: string
  roleStatus?: string
  graphRev?: number
  // A card made by a report that arrived before its spawn; not drawn until the spawn fills it in.
  provisional?: true
  effortSet?: EffortValue
  effortRan?: EffortValue
  // Raw model id, shortened when drawn.
  model?: string
}

declare module 'claude-code' {
  interface PluginState {
    'flow-viewer': {
      identity: Identity
      bossWorking: boolean
      bossAgents: string[]
      agentNodes: AgentNode[]
      droppedIds: string[]
      rootMessage: AgentMessage | null
      pipeline: PipelineGraph
      advisor: AdvisorState
      mainEffort: { ran?: EffortValue }
    }
  }
}

export type AdvisorReason = 'blocked-slice checkpoint (inferred)' | 'before-done checkpoint (inferred)' | 'unclassified'

export type AdvisorMarker = {
  id: string
  loop: string
  turnId: string
  stepIndex: number
  requestSeq: number
  reason: AdvisorReason
  startedAt?: number
  endedAt?: number
}

export type AdvisorState = {
  markers: AdvisorMarker[]
  requestSeq: number
  mainSpawnSeq: number
  mainDispatched: string[]
  lastLeadReport?: { agentId: string; subagentType: 'coding-lead' | 'test-lead'; blocked: boolean; mainSpawnSeq: number }
}
