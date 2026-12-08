export type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

declare module 'claude-code' {
  interface PluginState {
    'flow-viewer': { identity: Identity; bossWorking: boolean; bossAgents: string[] }
  }
}
