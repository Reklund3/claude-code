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
  if (view.ran !== undefined) return [{ text: effortWord(view.ran), dim: false }]
  if (view.set !== undefined) return [{ text: `set ${effortWord(view.set)}`, dim: true }]
  return []
}

export function fallbackSegment(view: EffortView, room: number): string {
  const first = effortLabels(view)[0]
  if (!first) return ''
  const seg = ` · ${first.text}`
  return Array.from(seg).length <= room ? seg : ''
}
