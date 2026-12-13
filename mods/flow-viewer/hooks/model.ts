import type { EffortLabel } from './effort'

export type ModelName = { full: string; family?: string }

export function modelName(raw: unknown): ModelName | undefined {
  if (typeof raw !== 'string') return undefined
  let s = raw.trim()
  if (s.length > 256 || !/^[\x20-\x7e]+$/.test(s)) return undefined
  s = s.replace(/\[[^\]]*\]$/, '')
  const at = s.lastIndexOf('claude-')
  if (at > 0) s = s.slice(at)
  s = s.replace(/@.*$/, '')
  s = s.replace(/-v\d+(:\d+)?$/, '')
  s = s.replace(/-\d{8}$/, '')
  s = s.replace(/-latest$/, '')
  s = s.replace(/^claude-/, '')
  if (s === '' || s.length > 64) return undefined
  let m = /^([A-Za-z]+)-(\d+)-(\d+)$/.exec(s)
  if (m) return { full: `${m[1]} ${m[2]}.${m[3]}`, family: m[1] }
  m = /^([A-Za-z]+)-(\d+)$/.exec(s)
  if (m) return { full: `${m[1]} ${m[2]}`, family: m[1] }
  m = /^(\d+)-(\d+)-([A-Za-z]+)$/.exec(s)
  if (m) return { full: `${m[3]} ${m[1]}.${m[2]}`, family: m[3] }
  m = /^(\d+)-([A-Za-z]+)$/.exec(s)
  if (m) return { full: `${m[2]} ${m[1]}`, family: m[2] }
  return { full: s }
}

export function modelTexts(name: ModelName | undefined): string[] {
  if (!name) return []
  return name.family ? [name.full, name.family] : [name.full]
}

export function borderPick(
  inside: number,
  labels: EffortLabel[],
  model: ModelName | undefined,
): { model?: string; label?: EffortLabel } {
  const width = Math.max(0, inside)
  const tiers = modelTexts(model)
  const first = labels[0]
  if (!first) {
    const t = tiers.find((x) => x.length <= width - 4)
    return t === undefined ? {} : { model: t }
  }
  const t = tiers.find((x) => width >= x.length + first.text.length + 7)
  if (t !== undefined) return { model: t, label: first }
  const label = labels.find((l) => l.text.length <= width - 4)
  return label ? { label } : {}
}

export function modelSegment(name: ModelName | undefined, room: number): string {
  if (!name) return ''
  const seg = ` · ${name.full}`
  return Array.from(seg).length <= room ? seg : ''
}
