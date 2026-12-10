export type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

export type AgentMessage = { dir: 'down' | 'up'; text: string; at?: number }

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
}

declare module 'claude-code' {
  interface PluginState {
    'flow-viewer': { identity: Identity; bossWorking: boolean; bossAgents: string[]; agentNodes: AgentNode[]; droppedIds: string[]; rootMessage: AgentMessage | null }
  }
}
