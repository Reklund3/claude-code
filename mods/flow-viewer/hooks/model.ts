export type ModelName = { full: string; family?: string }

const PREFIX = 'claude-'
const LIMIT = 64

export function modelName(raw: unknown): ModelName | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed.length > 256 || !/^[\x20-\x7e]+$/.test(trimmed)) return undefined
  const s = trimmed.replace(/\[[^\]]*\]$/, '').trimEnd()

  const last = s.lastIndexOf(PREFIX)
  if (last >= 0 && remainder(s, last) === '') return undefined

  let plain: string | undefined
  for (let at = last; at >= 0; at = at > 0 ? s.lastIndexOf(PREFIX, at - 1) : -1) {
    const rest = remainder(s, at)
    const parsed = familyVersion(rest)
    if (parsed) return rest.length > LIMIT ? undefined : parsed
    if (plain === undefined && rest !== '' && (at === 0 || './:'.includes(s.charAt(at - 1)))) plain = rest
  }

  // An '@' with 'claude-' after it is part of the prefix, not a suffix.
  const name = plain ?? stripVersionSuffixes(s.replace(/@(?!.*claude-).*$/, ''))
  if (name === '' || name.length > LIMIT) return undefined
  return familyVersion(name) ?? { full: name }
}

function remainder(s: string, at: number): string {
  return stripVersionSuffixes(s.slice(at).replace(/@.*$/, '')).replace(/^claude-/, '')
}

function stripVersionSuffixes(s: string): string {
  return s.replace(/-v\d+(:\d+)?$/, '').replace(/-latest$/, '').replace(/-\d{8}$/, '')
}

function familyVersion(s: string): ModelName | undefined {
  let m = /^([A-Za-z]+)-(\d+)-(\d+)$/.exec(s)
  if (m) return { full: `${m[1]} ${m[2]}.${m[3]}`, family: m[1] }
  m = /^([A-Za-z]+)-(\d+)$/.exec(s)
  if (m) return { full: `${m[1]} ${m[2]}`, family: m[1] }
  m = /^(\d+)-(\d+)-([A-Za-z]+)$/.exec(s)
  if (m) return { full: `${m[3]} ${m[1]}.${m[2]}`, family: m[3] }
  m = /^(\d+)-([A-Za-z]+)$/.exec(s)
  if (m) return { full: `${m[2]} ${m[1]}`, family: m[2] }
  return undefined
}

export function modelSegment(name: ModelName | undefined, room: number): string {
  if (!name) return ''
  const seg = ` · ${name.full}`
  return Array.from(seg).length <= room ? seg : ''
}
