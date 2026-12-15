import type { AgentInfo, Hook, VcsListedCopy, VcsWorkingCopy } from 'claude-code'
import { fit, isEstablishedCellText } from './render-text'

type Dollar = Parameters<Hook<'session.start'>>[0]

export const WORKTREE_SUFFIX = ' · worktree'
export const WORKTREE_SHORT_SUFFIX = ' · wt'
export const WORKTREE_BORDER_HORIZ = '═'
export const DEFAULT_BORDER_HORIZ = '─'
export const MIN_TRUNCATED_REF_CHARS = 8

export type WorktreeAgent = Pick<AgentInfo, 'id' | 'kind' | 'cwd'>

export type WorktreePorts = {
  cwd: Dollar['session']['cwd']
  agents: Dollar['agent']['list']
  list: Dollar['vcs']['list']
  detect: Dollar['vcs']['detect']
  invalidate: () => void
}

export type WorktreeInfo = {
  ref?: string
}

export type WorktreeSnapshot = {
  sessionCwd: string | undefined
  sessionRef: string | undefined
  worktrees: ReadonlyMap<string, WorktreeInfo>
  verifiedCwds: ReadonlySet<string>
}

type InternalState = {
  snapshot: WorktreeSnapshot
  inGitRepo: boolean
  sessionRawCwd: string | undefined
  sessionListedRoot: string | undefined
  sessionMainRoot: string | undefined
  worktreeEntries: ReadonlyMap<string, { rawCwd: string; listedRoot: string }>
  transientFailure?: boolean
}

// Single-cell characters whose terminal column width equals their UTF-16 length
// (isEstablishedCellText): printable ASCII U+0020-U+007E; Latin-1 letters
// U+00C0-U+00D6, U+00D8-U+00F6 and U+00F8-U+00FF; Latin Extended-A U+0100-U+017F;
// Latin Extended-B U+0180-U+024F; Latin Extended Additional U+1E00-U+1EFF
// (precomposed only); and the middle dot U+00B7 (·).
// Excludes control chars, soft hyphen, U+00A0-U+00BF signs other than ·, × and ÷,
// combining marks, CJK wide characters, and emoji.
const WINDOWS_DRIVE = /^([A-Za-z]):([\\/])(.*)$/
const BRANCH_TOKEN = /^[A-Za-z0-9._/@#:+-]{1,100}$/
const HEX_REVISION = /^[0-9a-fA-F]{7,64}$/
const ASCII_REVISION = /^[A-Za-z0-9._/@#:+-]{1,40}$/

async function readOptional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch {
    return undefined
  }
}

function emptySnapshot(sessionCwd?: string): WorktreeSnapshot {
  return {
    sessionCwd,
    sessionRef: undefined,
    worktrees: new Map(),
    verifiedCwds: new Set(),
  }
}

function emptyInternal(sessionCwd?: string): InternalState {
  return {
    snapshot: emptySnapshot(sessionCwd),
    inGitRepo: false,
    sessionRawCwd: undefined,
    sessionListedRoot: undefined,
    sessionMainRoot: undefined,
    worktreeEntries: new Map(),
  }
}

export function formatVcsRef(branch: unknown, revision?: unknown): string | undefined {
  if (typeof branch === 'string' && BRANCH_TOKEN.test(branch)) return branch
  if (typeof revision !== 'string') return undefined
  const trimmed = revision.trim()
  if (HEX_REVISION.test(trimmed)) return `@${trimmed.slice(0, 7).toLowerCase()}`
  if (ASCII_REVISION.test(trimmed)) return `@${trimmed.slice(0, 12)}`
  return undefined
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

function verifiedCopy(
  copy: VcsWorkingCopy | null | undefined,
  expectedListedRoot: string,
): { mainRoot: string; ref: string | undefined } | undefined {
  if (!copy || copy.vcs !== 'git') return undefined
  const detectedRoot = normalizePath(copy.root)
  if (detectedRoot === undefined || detectedRoot !== expectedListedRoot) return undefined
  const mainRoot = normalizePath(copy.mainRoot ?? copy.root)
  if (mainRoot === undefined) return undefined
  return { mainRoot, ref: formatVcsRef(copy.branch, copy.revision) }
}

function snapshotsVisiblyEqual(a: WorktreeSnapshot, b: WorktreeSnapshot): boolean {
  if (a.sessionRef !== b.sessionRef) return false
  if (a.worktrees.size !== b.worktrees.size) return false
  for (const [cwd, infoA] of a.worktrees) {
    if (!b.worktrees.has(cwd)) return false
    const infoB = b.worktrees.get(cwd)
    if (infoA.ref !== infoB?.ref) return false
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

async function resolveWorktreesInternal(
  ports: Pick<WorktreePorts, 'list' | 'detect'>,
  sessionCwd: string | undefined,
  roster: readonly WorktreeAgent[],
): Promise<InternalState> {
  const normSessionCwd = normalizePath(sessionCwd)
  const empty = emptyInternal(normSessionCwd)
  if (normSessionCwd === undefined || sessionCwd === undefined) return empty

  const listed = await readOptional(() => ports.list({ path: sessionCwd }))
  if (!Array.isArray(listed)) return { ...empty, transientFailure: true }

  const roots = uniqueGitRoots(listed)
  if (roots.length === 0) return empty

  const sessionListedRoot = matchDeepestRoot(normSessionCwd, roots)
  if (sessionListedRoot === undefined) return empty

  const sessionDetect = await readOptional(() => ports.detect({ path: sessionCwd }))
  const verifiedSession = verifiedCopy(sessionDetect, sessionListedRoot)
  if (verifiedSession === undefined) {
    return sessionDetect === undefined ? { ...empty, transientFailure: true } : empty
  }

  const worktrees = new Map<string, WorktreeInfo>()
  const worktreeEntries = new Map<string, { rawCwd: string; listedRoot: string }>()

  if (roots.length >= 2) {
    const candidates = new Map<string, { rawCwd: string; listedRoot: string }>()
    for (const agent of roster) {
      if (agent.kind !== 'local_agent') continue
      const normCwd = normalizePath(agent.cwd)
      if (normCwd === undefined || candidates.has(normCwd)) continue
      const agentListedRoot = matchDeepestRoot(normCwd, roots)
      if (agentListedRoot === undefined || agentListedRoot === sessionListedRoot) continue
      candidates.set(normCwd, { rawCwd: agent.cwd, listedRoot: agentListedRoot })
    }

    if (candidates.size > 0) {
      const results = await Promise.all(
        Array.from(candidates.entries()).map(async ([normCwd, entry]) => {
          const detected = await readOptional(() => ports.detect({ path: entry.rawCwd }))
          const verifiedCand = verifiedCopy(detected, entry.listedRoot)
          if (verifiedCand === undefined || verifiedCand.mainRoot !== verifiedSession.mainRoot) {
            return undefined
          }
          return { normCwd, entry, ref: verifiedCand.ref }
        }),
      )
      for (const item of results) {
        if (!item) continue
        worktrees.set(item.normCwd, item.ref === undefined ? {} : { ref: item.ref })
        worktreeEntries.set(item.normCwd, item.entry)
      }
    }
  }

  return {
    snapshot: {
      sessionCwd: normSessionCwd,
      sessionRef: verifiedSession.ref,
      worktrees,
      verifiedCwds: new Set(worktrees.keys()),
    },
    inGitRepo: true,
    sessionRawCwd: sessionCwd,
    sessionListedRoot,
    sessionMainRoot: verifiedSession.mainRoot,
    worktreeEntries,
  }
}

async function refreshKnownRefs(
  ports: Pick<WorktreePorts, 'detect'>,
  prev: InternalState,
): Promise<InternalState> {
  const { sessionRawCwd, sessionListedRoot, sessionMainRoot } = prev
  const normSessionCwd = prev.snapshot.sessionCwd
  if (!prev.inGitRepo || sessionRawCwd === undefined || sessionListedRoot === undefined || sessionMainRoot === undefined) {
    return prev
  }

  const sessionDetect = await readOptional(() => ports.detect({ path: sessionRawCwd }))
  const verifiedSession = verifiedCopy(sessionDetect, sessionListedRoot)
  if (verifiedSession === undefined || verifiedSession.mainRoot !== sessionMainRoot) {
    return emptyInternal(normSessionCwd)
  }

  const worktrees = new Map<string, WorktreeInfo>()
  const worktreeEntries = new Map<string, { rawCwd: string; listedRoot: string }>()

  if (prev.worktreeEntries.size > 0) {
    const results = await Promise.all(
      Array.from(prev.worktreeEntries.entries()).map(async ([normCwd, entry]) => {
        const detected = await readOptional(() => ports.detect({ path: entry.rawCwd }))
        const verifiedCand = verifiedCopy(detected, entry.listedRoot)
        if (verifiedCand === undefined || verifiedCand.mainRoot !== verifiedSession.mainRoot) {
          return undefined
        }
        return { normCwd, entry, ref: verifiedCand.ref }
      }),
    )
    for (const item of results) {
      if (!item) continue
      worktrees.set(item.normCwd, item.ref === undefined ? {} : { ref: item.ref })
      worktreeEntries.set(item.normCwd, item.entry)
    }
  }

  return {
    ...prev,
    snapshot: {
      sessionCwd: normSessionCwd,
      sessionRef: verifiedSession.ref,
      worktrees,
      verifiedCwds: new Set(worktrees.keys()),
    },
    worktreeEntries,
  }
}

export async function verifyWorktrees(
  ports: Pick<WorktreePorts, 'list' | 'detect'>,
  sessionCwd: string | undefined,
  roster: readonly WorktreeAgent[],
): Promise<WorktreeSnapshot> {
  return (await resolveWorktreesInternal(ports, sessionCwd, roster)).snapshot
}

export function monoWorktreeTitleBorders(
  titleLeft: number,
  titleRight: number,
  isWorktree: boolean,
): { left: string; right: string } {
  const h = isWorktree ? WORKTREE_BORDER_HORIZ : DEFAULT_BORDER_HORIZ
  return {
    left: `╭${h.repeat(Math.max(0, titleLeft))} `,
    right: ` ${h.repeat(Math.max(0, titleRight))}╮\n│ `,
  }
}

export function styleWorktreeBorder<T extends { left: string; middle?: string; right: string }>(
  parts: T,
  isWorktree: boolean,
): T {
  if (!isWorktree) return parts
  return {
    ...parts,
    left: parts.left.replace(/─/g, WORKTREE_BORDER_HORIZ),
    ...(parts.middle === undefined ? {} : { middle: parts.middle.replace(/─/g, WORKTREE_BORDER_HORIZ) }),
    right: parts.right.replace(/─/g, WORKTREE_BORDER_HORIZ),
  }
}

export function bossStatusRow(
  status: string,
  inside: number,
  branch: string | undefined,
): { leftPad: string; status: string; branch?: string; rightPad: string } {
  const safeInside = Math.max(0, inside)
  const centerStatusOnly = () => {
    const space = Math.max(0, safeInside - status.length)
    const left = Math.floor(space / 2)
    return {
      leftPad: ' '.repeat(left),
      status,
      rightPad: ' '.repeat(space - left),
    }
  }

  if (
    !branch ||
    !Number.isSafeInteger(inside) ||
    inside <= status.length ||
    !isEstablishedCellText(status) ||
    !isEstablishedCellText(branch)
  ) {
    return centerStatusOnly()
  }

  // Keep at least 1 cell of padding inside each vertical border bar ('│ ... │').
  const avail = inside - 2 - status.length
  let branchText: string | undefined
  if (avail > 0) {
    const full = ` · ${branch}`
    if (full.length <= avail) {
      branchText = full
    } else if (branch.length > MIN_TRUNCATED_REF_CHARS && avail >= 3 + MIN_TRUNCATED_REF_CHARS + 1) {
      branchText = ` · ${branch.slice(0, avail - 4)}…`
    }
  }

  if (branchText === undefined) return centerStatusOnly()

  const space = inside - status.length - branchText.length
  const left = Math.floor(space / 2)
  return {
    leftPad: ' '.repeat(left),
    status,
    branch: branchText,
    rightPad: ' '.repeat(space - left),
  }
}

export function fallbackBossBranchSuffix(
  columns: number,
  parts: readonly string[],
  branch: string | undefined,
): string {
  if (!branch || !Number.isSafeInteger(columns) || columns < 2 || !isEstablishedCellText(branch)) return ''
  let used = 0
  for (const part of parts) {
    if (!isEstablishedCellText(part)) return ''
    used += part.length
  }
  const avail = columns - 2 - used
  if (avail <= 0) return ''

  const full = ` · ${branch}`
  if (full.length <= avail) return full
  if (branch.length > MIN_TRUNCATED_REF_CHARS && avail >= 3 + MIN_TRUNCATED_REF_CHARS + 1) {
    return ` · ${branch.slice(0, avail - 4)}…`
  }
  return ''
}

export function monoStatusRow(
  row1: string,
  cells: number,
  worktree: WorktreeInfo | boolean | undefined,
): { status: string; worktree?: string; pad: string } {
  if (!worktree || !Number.isSafeInteger(cells) || cells <= 0 || !isEstablishedCellText(row1)) {
    return { status: fit(row1, Math.max(0, cells)), pad: '' }
  }
  const avail = cells - row1.length
  if (avail <= 0) return { status: fit(row1, cells), pad: '' }

  const ref = typeof worktree === 'object' ? worktree.ref : undefined
  if (ref !== undefined && isEstablishedCellText(ref)) {
    const full = ` · ${ref}`
    if (full.length <= avail) {
      return { status: row1, worktree: full, pad: ' '.repeat(avail - full.length) }
    }
    if (ref.length > MIN_TRUNCATED_REF_CHARS && avail >= 3 + MIN_TRUNCATED_REF_CHARS + 1) {
      const trunc = ` · ${ref.slice(0, avail - 4)}…`
      return { status: row1, worktree: trunc, pad: '' }
    }
    // Too narrow for the branch ref; the double-horizontal card border still marks the worktree.
    return { status: row1, pad: ' '.repeat(avail) }
  }

  if (WORKTREE_SUFFIX.length <= avail) {
    return { status: row1, worktree: WORKTREE_SUFFIX, pad: ' '.repeat(avail - WORKTREE_SUFFIX.length) }
  }
  return { status: row1, pad: ' '.repeat(avail) }
}

export function fallbackWorktreeSuffix(
  width: number,
  parts: readonly string[],
  worktree: WorktreeInfo | boolean | undefined,
): string {
  if (!worktree || !Number.isSafeInteger(width) || width < 2) return ''
  let used = 0
  for (const part of parts) {
    if (!isEstablishedCellText(part)) return ''
    used += part.length
  }
  const avail = width - 2 - used
  if (avail < WORKTREE_SHORT_SUFFIX.length) return ''

  const ref = typeof worktree === 'object' ? worktree.ref : undefined
  if (ref !== undefined && isEstablishedCellText(ref)) {
    const full = ` · wt:${ref}`
    if (full.length <= avail) return full
    if (ref.length > MIN_TRUNCATED_REF_CHARS && avail >= 6 + MIN_TRUNCATED_REF_CHARS + 1) {
      return ` · wt:${ref.slice(0, avail - 7)}…`
    }
    return WORKTREE_SHORT_SUFFIX
  }

  return avail >= WORKTREE_SUFFIX.length ? WORKTREE_SUFFIX : WORKTREE_SHORT_SUFFIX
}

export function createWorktree() {
  let state: InternalState = emptyInternal()
  let generation = 0
  let lastKey: string | undefined

  function snapshot(): WorktreeSnapshot {
    return state.snapshot
  }

  function sessionBranch(): string | undefined {
    return state.snapshot.sessionRef
  }

  function worktreeOf(agentCwd: unknown): WorktreeInfo | undefined {
    const norm = normalizePath(agentCwd)
    return norm === undefined ? undefined : state.snapshot.worktrees.get(norm)
  }

  function isWorktree(agentCwd: unknown): boolean {
    return worktreeOf(agentCwd) !== undefined
  }

  function invalidate(ports: Pick<WorktreePorts, 'invalidate'>, nextSessionCwd?: string) {
    generation += 1
    lastKey = undefined
    const hadVisible = state.snapshot.sessionRef !== undefined || state.snapshot.worktrees.size > 0
    state = emptyInternal(normalizePath(nextSessionCwd))
    if (hadVisible) ports.invalidate()
  }

  function commit(next: InternalState, ports: Pick<WorktreePorts, 'invalidate'>): WorktreeSnapshot {
    const changed = !snapshotsVisiblyEqual(state.snapshot, next.snapshot)
    state = next
    if (changed) ports.invalidate()
    return state.snapshot
  }

  async function runRefresh(
    ports: WorktreePorts,
    run: number,
    sessionCwd: string | undefined,
    roster: readonly WorktreeAgent[],
  ): Promise<WorktreeSnapshot | undefined> {
    const key = observationKey(normalizePath(sessionCwd), roster)
    lastKey = key

    const next = await resolveWorktreesInternal(ports, sessionCwd, roster)
    if (run !== generation) return undefined

    if (next.transientFailure && lastKey === key) lastKey = undefined
    return commit(next, ports)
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
    if (key === lastKey) {
      if (!state.inGitRepo) return state.snapshot
      const run = ++generation
      const next = await refreshKnownRefs(ports, state)
      if (run !== generation) return undefined
      return commit(next, ports)
    }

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

  return { snapshot, sessionBranch, worktreeOf, isWorktree, invalidate, refresh, reconcile, cwdChanged }
}
