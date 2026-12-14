import type { AgentInfo, Hook, VcsListedCopy, VcsWorkingCopy } from 'claude-code'

type Dollar = Parameters<Hook<'session.start'>>[0]

export const WORKTREE_SUFFIX = ' · worktree'

export type WorktreeAgent = Pick<AgentInfo, 'id' | 'kind' | 'cwd'>

export type WorktreePorts = {
  cwd: Dollar['session']['cwd']
  agents: Dollar['agent']['list']
  list: Dollar['vcs']['list']
  detect: Dollar['vcs']['detect']
  invalidate: () => void
}

export type WorktreeSnapshot = {
  sessionCwd: string | undefined
  verifiedCwds: ReadonlySet<string>
}

// Single-cell characters whose terminal column width equals their UTF-16 length:
// printable ASCII, middle dot (·), and Latin-1 letters (e.g. é in Résumé).
// Excludes control chars, soft hyphen, ambiguous punctuation, combining marks,
// CJK wide characters, and emoji.
const ESTABLISHED_CELL = /^[\x20-\x7e\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff]*$/
const WINDOWS_DRIVE = /^([A-Za-z]):([\\/])(.*)$/

function fit(text: string, columns: number): string {
  if (columns <= 0) return ''
  return text.length <= columns ? text.padEnd(columns) : `${text.slice(0, columns - 1)}…`
}

async function readOptional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch {
    return undefined
  }
}

export function normalizePath(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length === 0 || raw.includes('\0')) return undefined

  // Reject UNC paths and extended device prefixes (\\server\share, //server/share, \\?\..., /\, \/).
  if (raw.startsWith('\\\\') || raw.startsWith('/\\') || raw.startsWith('\\/')) return undefined
  if (raw.startsWith('//') && (raw.length === 2 || raw[2] !== '/')) return undefined

  const win = WINDOWS_DRIVE.exec(raw)
  if (win) {
    const drive = win[1]!.toUpperCase()
    const rest = win[3]!.replace(/\\/g, '/')
    const parts: string[] = []
    for (const part of rest.split('/')) {
      if (part === '' || part === '.') continue
      if (part === '..') return undefined
      parts.push(part)
    }
    return parts.length === 0 ? `${drive}:/` : `${drive}:/${parts.join('/')}`
  }

  if (!raw.startsWith('/')) return undefined

  const parts: string[] = []
  for (const part of raw.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') return undefined
    parts.push(part)
  }
  return parts.length === 0 ? '/' : `/${parts.join('/')}`
}

export function isPathAtOrUnder(dir: string, root: string): boolean {
  if (dir === root) return true
  if (root.endsWith('/')) return dir.startsWith(root)
  return dir.startsWith(`${root}/`)
}

export function uniqueGitRoots(copies: readonly VcsListedCopy[]): string[] {
  const seen = new Set<string>()
  const roots: string[] = []
  for (const copy of copies) {
    if (!copy || copy.vcs !== 'git') continue
    const normalized = normalizePath(copy.path)
    if (normalized === undefined || seen.has(normalized)) continue
    seen.add(normalized)
    roots.push(normalized)
  }
  return roots
}

export function matchDeepestRoot(dir: string, roots: readonly string[]): string | undefined {
  let best: string | undefined
  for (const root of roots) {
    if (!isPathAtOrUnder(dir, root)) continue
    if (best === undefined || root.length > best.length) best = root
  }
  return best
}

function verifiedMainRoot(copy: VcsWorkingCopy | null | undefined, expectedListedRoot: string): string | undefined {
  if (!copy || copy.vcs !== 'git') return undefined
  const detectedRoot = normalizePath(copy.root)
  if (detectedRoot === undefined || detectedRoot !== expectedListedRoot) return undefined
  return normalizePath(copy.mainRoot ?? copy.root)
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

function observationKey(sessionCwd: string | undefined, roster: readonly WorktreeAgent[]): string {
  const cwds = new Set<string>()
  for (const agent of roster) {
    if (agent.kind !== 'local_agent') continue
    const norm = normalizePath(agent.cwd)
    if (norm !== undefined) cwds.add(norm)
  }
  return `${sessionCwd ?? ''}\0${Array.from(cwds).sort().join('\0')}`
}

export async function verifyWorktrees(
  ports: Pick<WorktreePorts, 'list' | 'detect'>,
  sessionCwd: string | undefined,
  roster: readonly WorktreeAgent[],
): Promise<WorktreeSnapshot> {
  const normSessionCwd = normalizePath(sessionCwd)
  const empty: WorktreeSnapshot = { sessionCwd: normSessionCwd, verifiedCwds: new Set() }
  if (normSessionCwd === undefined || sessionCwd === undefined) return empty

  const listed = await readOptional(() => ports.list({ path: sessionCwd }))
  if (!Array.isArray(listed)) return empty

  const roots = uniqueGitRoots(listed)
  if (roots.length < 2) return empty

  const sessionListedRoot = matchDeepestRoot(normSessionCwd, roots)
  if (sessionListedRoot === undefined) return empty

  const sessionDetect = await readOptional(() => ports.detect({ path: sessionCwd }))
  const sessionMainRoot = verifiedMainRoot(sessionDetect, sessionListedRoot)
  if (sessionMainRoot === undefined) return empty

  const candidates = new Map<string, { rawCwd: string; listedRoot: string }>()
  for (const agent of roster) {
    if (agent.kind !== 'local_agent') continue
    const normCwd = normalizePath(agent.cwd)
    if (normCwd === undefined || candidates.has(normCwd)) continue
    const agentListedRoot = matchDeepestRoot(normCwd, roots)
    if (agentListedRoot === undefined || agentListedRoot === sessionListedRoot) continue
    candidates.set(normCwd, { rawCwd: agent.cwd, listedRoot: agentListedRoot })
  }

  if (candidates.size === 0) return empty

  const verifiedCwds = new Set<string>()
  await Promise.all(
    Array.from(candidates.entries()).map(async ([normCwd, { rawCwd, listedRoot }]) => {
      const detected = await readOptional(() => ports.detect({ path: rawCwd }))
      const candidateMainRoot = verifiedMainRoot(detected, listedRoot)
      if (candidateMainRoot !== undefined && candidateMainRoot === sessionMainRoot) {
        verifiedCwds.add(normCwd)
      }
    }),
  )

  return { sessionCwd: normSessionCwd, verifiedCwds }
}

export function monoStatusRow(
  row1: string,
  cells: number,
  showWorktree: boolean,
): { status: string; worktree?: string; pad: string } {
  if (!showWorktree || !Number.isSafeInteger(cells) || cells <= 0 || !ESTABLISHED_CELL.test(row1)) {
    return { status: fit(row1, Math.max(0, cells)), pad: '' }
  }
  const used = row1.length + WORKTREE_SUFFIX.length
  if (used > cells) return { status: fit(row1, cells), pad: '' }
  return { status: row1, worktree: WORKTREE_SUFFIX, pad: ' '.repeat(cells - used) }
}

export function fallbackWorktreeSuffix(
  width: number,
  parts: readonly string[],
  showWorktree: boolean,
): string {
  if (!showWorktree || !Number.isSafeInteger(width) || width < 2) return ''
  let used = 0
  for (const part of parts) {
    if (!ESTABLISHED_CELL.test(part)) return ''
    used += part.length
  }
  return width - 2 - used >= WORKTREE_SUFFIX.length ? WORKTREE_SUFFIX : ''
}

export function createWorktree() {
  let current: WorktreeSnapshot = { sessionCwd: undefined, verifiedCwds: new Set() }
  let generation = 0
  let lastKey: string | undefined

  function snapshot(): WorktreeSnapshot {
    return current
  }

  function isWorktree(agentCwd: unknown): boolean {
    const norm = normalizePath(agentCwd)
    return norm !== undefined && current.verifiedCwds.has(norm)
  }

  function invalidate(ports: Pick<WorktreePorts, 'invalidate'>, nextSessionCwd?: string) {
    generation += 1
    lastKey = undefined
    const hadBadges = current.verifiedCwds.size > 0
    current = { sessionCwd: normalizePath(nextSessionCwd), verifiedCwds: new Set() }
    if (hadBadges) ports.invalidate()
  }

  async function runRefresh(
    ports: WorktreePorts,
    run: number,
    sessionCwd: string | undefined,
    roster: readonly WorktreeAgent[],
  ): Promise<WorktreeSnapshot | undefined> {
    const key = observationKey(normalizePath(sessionCwd), roster)
    lastKey = key

    const next = await verifyWorktrees(ports, sessionCwd, roster)
    if (run !== generation) return undefined

    const changed = !setsEqual(current.verifiedCwds, next.verifiedCwds)
    current = next
    if (changed) ports.invalidate()
    return next
  }

  async function refresh(
    ports: WorktreePorts,
    input: { sessionCwd?: string; roster?: readonly WorktreeAgent[] } = {},
  ): Promise<WorktreeSnapshot | undefined> {
    const run = ++generation
    const sessionCwd = input.sessionCwd !== undefined
      ? input.sessionCwd
      : await readOptional(() => ports.cwd())
    if (run !== generation) return undefined

    const roster = input.roster !== undefined
      ? input.roster
      : (await readOptional(() => ports.agents())) ?? []
    if (run !== generation) return undefined
    if (!Array.isArray(roster)) return undefined

    return runRefresh(ports, run, sessionCwd, roster)
  }

  async function reconcile(
    ports: WorktreePorts,
    input: { sessionCwd?: string; roster: readonly WorktreeAgent[] },
  ): Promise<WorktreeSnapshot | undefined> {
    const before = generation
    const sessionCwd = input.sessionCwd !== undefined
      ? input.sessionCwd
      : await readOptional(() => ports.cwd())
    if (before !== generation) return undefined

    const key = observationKey(normalizePath(sessionCwd), input.roster)
    if (key === lastKey) return current

    const run = ++generation
    return runRefresh(ports, run, sessionCwd, input.roster)
  }

  async function cwdChanged(
    ports: WorktreePorts,
    e: Parameters<Hook<'classic.CwdChanged'>>[1],
  ): Promise<WorktreeSnapshot | undefined> {
    if (e.agent_id !== undefined) return undefined
    invalidate(ports, e.new_cwd)
    return refresh(ports, { sessionCwd: e.new_cwd })
  }

  return { snapshot, isWorktree, invalidate, refresh, reconcile, cwdChanged }
}
