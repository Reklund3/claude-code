import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

type Dollar = Parameters<Hook<'session.start'>>[0]

type Identity = {
  sessionTitle?: string
  classicAgentType?: string
  infoAgentType?: string
  sessionId?: string
}

const PANE = 'flow'
const COMMAND = 'agentflow-kenobi'

const identity = atom({ plugin: 'flow-viewer', key: 'identity' } as const, {})
const bossWorking = atom({ plugin: 'flow-viewer', key: 'bossWorking' } as const, false)

function sessionLabel(id: Identity): { label: string; value: string } {
  if (id.sessionTitle) return { label: 'Session name', value: id.sessionTitle }

  return { label: 'Session id', value: id.sessionId ?? '' }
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

export const register: Register = on => {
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

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) await update($, bossWorking, (): boolean => false)

    return next(e)
  })

  on('command.run', { command: COMMAND }, async $ => {
    const panes = await $.ui.panes()
    if (panes.some(p => p.id === PANE)) {
      await $.ui.close({ id: PANE })
    } else {
      await $.ui.open({ id: PANE, title: 'Pipeline flow', closeOnEscape: true, columns: 48 })
    }

    return {}
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const id: Identity = await read($, identity)
    const working: boolean = await read($, bossWorking)
    const session = sessionLabel(id)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>{session.label}</Text>
          <Text> {session.value}</Text>
        </Box>
        <Box flexDirection="row">
          <Text bold>Root agent</Text>
          <Text> {agentLabel(id)}</Text>
        </Box>
        <Box flexDirection="row">
          <Text bold>Boss</Text>
          <Text> {working ? 'working' : 'idle'}</Text>
        </Box>
      </Box>
    )
  })
}
