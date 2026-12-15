import type { ElementTable } from 'claude-code'
import type { EffortValue } from '../types'
import { cardBottom, cardDrawable, cardTitle, codepoints, fallbackParts, fit, messageRows } from './card-layout'
import { effortLabels } from './effort'
import type { ModelName } from './model'
import { fallbackBossBranchSuffix, fallbackWorktreeSuffix } from './worktree'
import type { WorktreeInfo } from './worktree'

export type EffortView = { set?: EffortValue; ran?: EffortValue }

export type CardView = {
  key: string
  mode: 'flat' | 'nested'
  width: number
  title: string
  type: string
  status: string
  processStatus: boolean
  statusColor: string | undefined
  borderColor: string
  arrivalColor: string | undefined
  dimmed: boolean | undefined
  model: ModelName | undefined
  effort: EffortView
  branch: string | undefined
  worktree: WorktreeInfo | undefined
  fallbackLead: string
  description: { grid: string; fallback: string }
  message: { dir: 'down' | 'up'; text: string } | undefined
  cellFields: string[]
}

export function renderCardBottom(Text: ElementTable['Text'], bottom: ReturnType<typeof cardBottom>, borderColor: string, statusColor?: string) {
  return (
    <Text>
      <Text color={borderColor}>{bottom.left}</Text>
      {bottom.type || null}
      {bottom.status ? <Text color={statusColor}>{bottom.status}</Text> : null}
      {bottom.middle ? <Text color={borderColor}>{bottom.middle}</Text> : null}
      {bottom.model || null}
      {bottom.effort ? <Text {...(bottom.effort.dim ? { dimColor: true } : {})}>{bottom.effort.text}</Text> : null}
      {bottom.right ? <Text color={borderColor}>{bottom.right}</Text> : null}
    </Text>
  )
}

function renderFlatCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, view: CardView) {
  const { key, width, title, status, borderColor, arrivalColor, model, effort, branch, message } = view
  const inside = width - 2
  if (!cardDrawable({ mode: 'flat', width, status, fields: view.cellFields })) {
    const fallback = fallbackParts(effort, model, width - 2 - codepoints(title) - codepoints(status) - 1)
    const suffix = fallbackBossBranchSuffix(width, [title, ` ${status}`, fallback.model, fallback.effort], branch)
    return (
      <Box key={key} flexDirection="row" borderStyle="round" borderColor={arrivalColor ?? borderColor}>
        <Text wrap="truncate-end">
          <Text bold>{title}</Text>
          <Text> {status}</Text>
          {suffix ? <Text dimColor>{suffix}</Text> : null}
          {fallback.model ? <Text>{fallback.model}</Text> : null}
          <Text {...(fallback.effort && effortLabels(effort)[0]?.dim ? { dimColor: true } : {})}>{fallback.effort}</Text>
          {message !== undefined && message.text !== '' ? <Text>{` · ${message.text}`}</Text> : null}
        </Text>
      </Box>
    )
  }

  const top = cardTitle(width, title, undefined, branch)
  const bottom = cardBottom({ width, type: view.type, status, model, effort: effortLabels(effort) })

  return (
    <Box key={key} mono>
      <Text>
        <Text color={borderColor}>{top.left}</Text>
        <Text bold>{top.title}</Text>
        {top.suffix ? <Text dimColor>{top.suffix}</Text> : null}
        <Text color={borderColor}>{`${top.right}\n`}</Text>
        {messageRows('flat', message, inside - 2).map((row, index) => (
          <Text key={String(index)}>
            <Text color={arrivalColor ?? borderColor}>{'│ '}</Text>
            <Text wrap="truncate-end">{row}</Text>
            <Text color={borderColor}>{' │\n'}</Text>
          </Text>
        ))}
        {renderCardBottom(Text, bottom, borderColor)}
      </Text>
    </Box>
  )
}

export function renderCard({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, view: CardView) {
  if (view.mode === 'flat') return renderFlatCard({ Box, Text }, view)

  const { key, width, title, type, status, processStatus, statusColor, borderColor, arrivalColor, dimmed, model, effort, worktree, fallbackLead, description, message } = view
  const drawable = cardDrawable({ mode: view.mode, width, status, fields: view.cellFields })
  if (!drawable) {
    const fallback = fallbackParts(effort, model, width - 2 - codepoints(title) - codepoints(fallbackLead))
    const worktreeTag = fallbackWorktreeSuffix(width, [title, fallbackLead, fallback.model, fallback.effort], worktree)
    const row3 = message === undefined
      ? ''
      : `${message.dir === 'down' ? '▶' : '◀'} ${message.text || (message.dir === 'down' ? '(no prompt)' : '(no text)')}`
    return (
      <Box key={key} flexDirection="column" borderStyle="round" borderColor={arrivalColor ?? borderColor} borderDimColor={dimmed}>
        <Text wrap="truncate-end" dimColor={dimmed}>
          <Text bold>{title}</Text>
          <Text color={statusColor}>{fallbackLead}</Text>
          {worktreeTag ? <Text dimColor>{worktreeTag}</Text> : null}
          {fallback.model || null}
          {fallback.effort && effortLabels(effort)[0]?.dim ? <Text dimColor>{fallback.effort}</Text> : fallback.effort}
        </Text>
        <Text wrap="truncate-end" dimColor={dimmed}>{description.fallback}</Text>
        <Text wrap="truncate-end" dimColor={dimmed}>{row3 || ' '}</Text>
      </Box>
    )
  }

  const cells = width - 4
  const top = cardTitle(width, title, worktree)
  const bottom = cardBottom({
    width,
    type,
    status,
    processStatus,
    model,
    effort: effortLabels(effort),
    worktree: worktree !== undefined,
  })
  const [firstMessageLine, secondMessageLine] = messageRows('nested', message, cells)

  return (
    <Box key={key} mono>
      <Text dimColor={dimmed}>
        <Text color={borderColor}>{top.left}</Text>
        <Text bold>{top.title}</Text>
        {top.suffix ? <Text dimColor>{top.suffix}</Text> : null}
        <Text color={borderColor}>{`${top.right}\n│ `}</Text>
        <Text>{fit(description.grid, cells)}</Text>
        <Text color={borderColor}>{' │\n'}</Text>
        <Text color={arrivalColor ?? borderColor}>{'│ '}</Text>
        <Text>{firstMessageLine}</Text>
        <Text color={borderColor}>{' │\n'}</Text>
        <Text color={arrivalColor ?? borderColor}>{'│ '}</Text>
        <Text>{secondMessageLine}</Text>
        <Text color={borderColor}>{' │\n'}</Text>
        {renderCardBottom(Text, bottom, borderColor, statusColor)}
      </Text>
    </Box>
  )
}
