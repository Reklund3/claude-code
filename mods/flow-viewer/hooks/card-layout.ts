import { effortLabels, fallbackSegment } from './effort'
import type { EffortLabel } from './effort'
import { modelSegment } from './model'
import type { ModelName } from './model'
import { fit, isCellText } from './render-text'
import { DEFAULT_BORDER_HORIZ, WORKTREE_BORDER_HORIZ, fallbackBossBranchSuffix, monoStatusRow } from './worktree'
import type { WorktreeInfo } from './worktree'

const SEPARATOR = ' · '

type EffortView = Parameters<typeof effortLabels>[0]

export function cardTitle(width: number, name: string, worktree?: WorktreeInfo, branch?: string) {
  // Corners, spaces on both sides of the title block, and one dash per side.
  const room = width - 6
  const title = name.slice(0, room).trimEnd()
  const suffix = worktree
    ? monoStatusRow(title, room, worktree).worktree ?? ''
    : fallbackBossBranchSuffix(width - 4, [title], branch)
  const dashes = width - 4 - title.length - suffix.length
  const left = Math.floor(dashes / 2)
  const dash = worktree ? WORKTREE_BORDER_HORIZ : DEFAULT_BORDER_HORIZ

  return { title, suffix, left: `╭${dash.repeat(left)} `, right: ` ${dash.repeat(dashes - left)}╮` }
}

type BottomOptions = {
  width: number
  type: string
  status: string
  processStatus?: boolean
  model?: ModelName
  effort: EffortLabel[]
  worktree?: boolean
}

export function cardBottom({ width, type, status, processStatus, model, effort, worktree }: BottomOptions) {
  const dash = worktree ? WORKTREE_BORDER_HORIZ : DEFAULT_BORDER_HORIZ
  const plain = {
    left: `╰${dash.repeat(width - 2)}╯`, type: '', status: '', middle: '', model: '', effort: undefined, right: '',
  }
  if (!processStatus && width <= 12) return plain

  let shownType = type ? `${type}${SEPARATOR}` : ''
  let shownModel = model?.full ?? ''
  let label = effort[0]
  const rightText = () => [shownModel, label?.text].filter(Boolean).join(SEPARATOR)
  const fits = () => {
    const right = rightText()
    return shownType.length + status.length + (right ? right.length + 9 : 6) <= width
  }

  if (!fits()) shownModel = model?.family ?? ''
  if (!fits()) shownModel = ''
  const prefix = status.lastIndexOf(': ')
  if (!fits() && processStatus) status = prefix >= 0 ? status.slice(prefix + 2).trimStart() : status.replace(/^(?:TEST-)?STATUS:\s*/, '')
  if (!fits()) shownType = ''
  if (!fits()) label = undefined
  if (!fits()) return plain

  const right = rightText()
  const dashes = width - shownType.length - status.length - (right ? right.length + 8 : 5)
  const middle = ` ${dash.repeat(dashes)}${right ? ' ' : '╯'}`

  return {
    left: `╰${dash} `,
    type: shownType,
    status,
    middle,
    model: shownModel && label ? `${shownModel}${SEPARATOR}` : shownModel,
    effort: label,
    right: right ? ` ${dash}╯` : '',
  }
}

export { fit }

export function wrapMessage(text: string, columns: number): [string, string] {
  if (text.length <= columns) return [fit(text, columns), fit('', columns)]

  // The only space in an otherwise unbroken word can be the one after the arrow.
  const space = text.lastIndexOf(' ', columns)
  const at = space > 1 ? space : columns
  const rest = text.slice(at).trimStart()

  return [fit(text.slice(0, at), columns), fit(rest ? `  ${rest}` : '', columns)]
}

export function codepoints(text: string): number {
  return Array.from(text).length
}

export function fallbackParts(view: EffortView, model: ModelName | undefined, room: number): { model: string; effort: string } {
  const modelSeg = modelSegment(model, room)
  if (effortLabels(view).length === 0) return { model: modelSeg, effort: '' }

  const effortSeg = fallbackSegment(view, room - codepoints(modelSeg))
  if (modelSeg && effortSeg) return { model: modelSeg, effort: effortSeg }

  const effortAlone = fallbackSegment(view, room)
  if (effortAlone) return { model: '', effort: effortAlone }

  return { model: modelSeg, effort: '' }
}

type DrawableOptions = { mode: 'nested' | 'flat'; width: number; status: string; fields: string[] }

export function cardDrawable({ mode, width, status, fields }: DrawableOptions): boolean {
  if (mode === 'nested') return width >= 11 && fields.every(isCellText)

  return width - 2 >= Math.max(7, status.length) && fields[0] !== '' && fields.every(isCellText)
}

export function messageRows(mode: 'nested' | 'flat', message: { dir: 'down' | 'up'; text: string } | undefined, cells: number): string[] {
  if (mode === 'flat') return message === undefined ? [] : [fit(message.text, cells)]
  if (message === undefined) return [...wrapMessage('', cells)]

  return [...wrapMessage(`${message.dir === 'down' ? '▶' : '◀'} ${message.text || (message.dir === 'down' ? '(no prompt)' : '(no text)')}`, cells)]
}
