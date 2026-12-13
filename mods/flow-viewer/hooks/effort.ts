import type { EffortValue } from '../types'

export type EffortLabel = { text: string; dim: boolean }
type EffortView = { set?: EffortValue; ran?: EffortValue }

const WORDS = ['low', 'medium', 'high', 'xhigh', 'max']

export function parseEffort(raw: unknown): EffortValue | undefined {
  if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 1 ? raw : undefined
  if (typeof raw !== 'string') return undefined
  if (WORDS.includes(raw)) return raw as EffortValue
  if (!/^[1-9][0-9]*$/.test(raw)) return undefined
  const n = Number(raw)
  return Number.isSafeInteger(n) ? n : undefined
}

export function effortWord(v: EffortValue): string {
  return String(v)
}

export function effortLabels(view: EffortView): EffortLabel[] {
  if (view.ran !== undefined) {
    const r = effortWord(view.ran)
    return [{ text: `effort ${r}`, dim: false }, { text: r, dim: false }]
  }
  if (view.set !== undefined) {
    const c = effortWord(view.set)
    return [{ text: `effort set ${c}`, dim: true }, { text: `set ${c}`, dim: true }]
  }
  return []
}

export function bottomBorder(inside: number, labels: EffortLabel[]): string {
  const width = Math.max(0, inside)
  const label = labels.find((l) => l.text.length <= width - 4)
  if (!label) return '╰' + '─'.repeat(width) + '╯'
  return '╰' + '─'.repeat(width - label.text.length - 3) + ' ' + label.text + ' ─╯'
}

export function fallbackSegment(view: EffortView, room: number): string {
  const first = effortLabels(view)[0]
  if (!first) return ''
  const seg = ` · ${first.text}`
  return Array.from(seg).length <= room ? seg : ''
}
