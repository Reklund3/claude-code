export type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

export type AgentNode = {
  id: string
  parentId?: string
  type: string
  name?: string
  label: string
  status: 'running' | 'waiting' | 'completed' | 'failed' | 'stopped'
  message?: { dir: 'down' | 'up'; text: string }
}

declare module 'claude-code' {
  interface PluginState {
    'flow-viewer': { identity: Identity; bossWorking: boolean; bossAgents: string[]; agentNodes: AgentNode[]; droppedNodes: number }
  }
}
