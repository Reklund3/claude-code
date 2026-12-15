// Native acceptance and unit tests for branch display and worktree visual distinction
// (see `git show f9dab60:flow-viewer-later-phases-2026-12-06.md`).
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, elems, findKey, paneProps, start, textOf } from './harness'
import { LANE } from '../hooks/packetRoutes'
import {
  DEFAULT_BORDER_HORIZ,
  WORKTREE_BORDER_HORIZ,
  WORKTREE_SHORT_SUFFIX,
  WORKTREE_SUFFIX,
  fallbackWorktreeSuffix,
  formatVcsRef,
  isPathAtOrUnder,
  matchDeepestRoot,
  monoStatusRow,
  monoWorktreeTitleBorders,
  normalizePath,
  styleWorktreeBorder,
  uniqueGitRoots,
} from '../hooks/worktree'

const T = 1_000_000

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeAgent(id: string, cwd: string, overrides: Record<string, any> = {}) {
  return {
    id,
    description: 'implement slice',
    type: 'coder',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'implement slice',
    startTime: T,
    cwd,
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...overrides,
  }
}

function worktreeHarness($: any, on: any) {
  const h = baseHarness($, on)
  const clock = mock.clock(on, { now: T })
  h.clock = clock
  h.sessionCwd = '/repo/app' as string | undefined
  h.cwdDeny = false
  h.agents = [] as any[]
  h.listedCopies = [] as any[]
  h.listDeny = false
  h.listCalls = [] as string[]
  h.detectCalls = [] as string[]
  h.detectHandler = undefined as ((path: string) => any) | undefined
  h.listHandler = undefined as ((path: string) => any) | undefined
  h.invalidations = 0
  h.usage = undefined as any

  on('ui.status', () => ({ value: undefined }))
  on('ui.invalidate', () => {
    h.invalidations += 1
    return { value: undefined }
  })
  on('session.usage', () => (h.usage ? { value: h.usage } : { deny: 'usage unavailable' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => {
    if (h.cwdDeny || h.sessionCwd === undefined) return { deny: 'cwd unavailable' }
    return { value: h.sessionCwd }
  })
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('agent.list', () => ({ value: h.agents.slice() }))
  on('agent.spawn', (_: any, e: any) => ({
    agentId: e.name ?? 'bg-1',
    model: 'claude-sonnet-5-5',
  }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('classic.CwdChanged', () => ({}))
  on('vcs.list', async (_: any, e: any) => {
    h.listCalls.push(e.path)
    if (h.listHandler) return h.listHandler(e.path)
    if (h.listDeny) throw new Error('vcs list denied')
    return h.listedCopies.slice()
  })
  on('vcs.detect', async (_: any, e: any) => {
    h.detectCalls.push(e.path)
    if (h.detectHandler) return h.detectHandler(e.path)
    return null
  })

  return h
}

function spawn($: any, name: string, description: string) {
  return $.agent.spawn({
    subagentType: 'coder',
    name,
    description,
    prompt: 'go',
    fork: false,
    background: true,
  })
}

function completeTurn($: any, turnId: string) {
  return $.turn.complete({ turnId, answer: { text: '' } })
}

function emitCwdChanged($: any, input: { old_cwd: string; new_cwd: string; agent_id?: string }) {
  return $.classic.CwdChanged({
    session_id: 's',
    transcript_path: '',
    cwd: input.new_cwd,
    ...input,
  })
}

function hasDimmedText(node: any, target: string, inheritedDim = false): boolean {
  if (typeof node === 'string') return inheritedDim && node.includes(target)
  if (!node || typeof node !== 'object') return false
  const dim = inheritedDim || node.props?.dimColor === true
  for (const kid of Array.isArray(node.children) ? node.children : []) {
    if (hasDimmedText(kid, target, dim)) return true
  }
  return false
}

function cardLines(card: any): string[] {
  return textOf(card).split('\n')
}

function hasDoubleBorders(card: any): boolean {
  const lines = cardLines(card)
  const top = lines[0] ?? ''
  const bottom = lines[lines.length - 1] ?? ''
  return (
    top.startsWith('╭') &&
    top.endsWith('╮') &&
    top.includes(WORKTREE_BORDER_HORIZ) &&
    !top.includes(DEFAULT_BORDER_HORIZ) &&
    bottom.startsWith('╰') &&
    bottom.endsWith('╯') &&
    bottom.includes(WORKTREE_BORDER_HORIZ) &&
    !bottom.includes(DEFAULT_BORDER_HORIZ)
  )
}

function hasStandardBorders(card: any): boolean {
  const lines = cardLines(card)
  const top = lines[0] ?? ''
  const bottom = lines[lines.length - 1] ?? ''
  return (
    top.startsWith('╭') &&
    top.endsWith('╮') &&
    top.includes(DEFAULT_BORDER_HORIZ) &&
    !top.includes(WORKTREE_BORDER_HORIZ) &&
    bottom.startsWith('╰') &&
    bottom.endsWith('╯') &&
    bottom.includes(DEFAULT_BORDER_HORIZ) &&
    !bottom.includes(WORKTREE_BORDER_HORIZ)
  )
}

test('W-01 Path normalization, whole-component deepest root matching, and VCS ref formatting', () => {
  expect(normalizePath('/')).toBe('/')
  expect(normalizePath('///')).toBe('/')
  expect(normalizePath('/./.')).toBe('/')
  expect(normalizePath('/repo/./work//src/')).toBe('/repo/work/src')
  expect(normalizePath('/Repo/Work')).toBe('/Repo/Work')
  expect(normalizePath('c:\\')).toBe('C:/')
  expect(normalizePath('C:/./')).toBe('C:/')
  expect(normalizePath('c:\\Repo\\.\\Work//Sub\\')).toBe('C:/Repo/Work/Sub')

  for (const bad of [
    '',
    'repo/src',
    './repo',
    '../repo',
    '/repo/../other',
    'C:repo',
    'C:',
    'C:\\repo\\..\\other',
    '\\\\server\\share\\repo',
    '//server/share/repo',
    '//',
    '\\\\?\\C:\\repo',
    '/\\repo',
    '\\/repo',
    '~/repo',
    '/repo/\0bad',
    undefined,
  ]) {
    expect(normalizePath(bad)).toBeUndefined()
  }

  expect(isPathAtOrUnder('/repo/work/src', '/repo/work')).toBe(true)
  expect(isPathAtOrUnder('/repo/work-old/src', '/repo/work')).toBe(false)
  expect(isPathAtOrUnder('C:/repo', 'C:/')).toBe(true)
  expect(isPathAtOrUnder('D:/repo', 'C:/')).toBe(false)

  const roots = uniqueGitRoots([
    { path: '/repo/', vcs: 'git' },
    { path: '/repo/work/.', vcs: 'git' },
    { path: '/repo/work', vcs: 'git' },
    { path: '/repo/other', vcs: 'hg' },
  ])
  expect(roots).toEqual(['/repo', '/repo/work'])
  expect(matchDeepestRoot('/repo/work/src', roots)).toBe('/repo/work')
  expect(matchDeepestRoot('/repo/work-old/src', roots)).toBe('/repo')

  // VCS ref formatting: attached branches, detached short SHAs, non-hex tokens, and invalid inputs
  expect(formatVcsRef('main', 'abcdef0123456789')).toBe('main')
  expect(formatVcsRef('feat/flow-viewer-worktree', null)).toBe('feat/flow-viewer-worktree')
  expect(formatVcsRef('release/v2.1.0+rc.1#42', null)).toBe('release/v2.1.0+rc.1#42')
  expect(formatVcsRef(null, 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678')).toBe('@a1b2c3d')
  expect(formatVcsRef('', 'deadbee')).toBe('@deadbee')
  expect(formatVcsRef(null, 'svn-r1234567890abcd')).toBe('@svn-r1234567')
  expect(formatVcsRef('bad branch', '9876543210fedcba')).toBe('@9876543')
  expect(formatVcsRef('a'.repeat(101), null)).toBeUndefined()
  expect(formatVcsRef('feat\ninject', 'bad rev')).toBeUndefined()
  expect(formatVcsRef(null, null)).toBeUndefined()

  // Border styling helpers leave non-worktree borders identical and convert only ─ on worktree borders
  expect(monoWorktreeTitleBorders(3, 4, false)).toEqual({ left: '╭─── ', right: ' ────╮\n│ ' })
  expect(monoWorktreeTitleBorders(3, 4, true)).toEqual({ left: '╭═══ ', right: ' ════╮\n│ ' })
  expect(
    styleWorktreeBorder({ left: '╰─ ', model: 'sonnet 5.5', middle: ' ─── ', right: ' ─╯' }, true),
  ).toEqual({ left: '╰═ ', model: 'sonnet 5.5', middle: ' ═══ ', right: ' ═╯' })
})

test('W-02 Single-worktree repository renders session Branch header row, zero candidate detect calls, and standard borders', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [{ path: '/repo', vcs: 'git' }]
  let sessionBranch: string | null = 'feat/session-branch'
  let sessionRev: string | null = '9f8e7d6c5b4a3210'
  h.detectHandler = () => ({
    vcs: 'git',
    root: '/repo',
    mainRoot: null,
    revision: sessionRev,
    branch: sessionBranch,
    defaultBranch: 'main',
    remote: null,
  })
  h.agents = [makeAgent('same-copy', '/repo/src')]

  await start($)
  expect(h.detectCalls).toEqual(['/repo/app'])

  const ui = await drawPane($, 'terminal', paneProps(50))
  const tree = await ui.drawn()
  const sameCard = findKey(tree, 'card-same-copy')
  const bossCard = findKey(tree, 'root-agent')

  // The session branch is a muted suffix after the title on the Boss card's top border; no separate Branch row exists.
  expect(findKey(tree, 'session-branch')).toBeUndefined()
  expect(textOf(bossCard)).toContain(' · feat/session-branch')
  expect(hasStandardBorders(sameCard)).toBe(true)
  expect(hasStandardBorders(bossCard)).toBe(true)
  expect(textOf(sameCard)).not.toContain('feat/session-branch')
  expect(textOf(sameCard)).not.toContain('worktree')
  await ui.unmount()

  // Detached HEAD session displays @<sha7>
  sessionBranch = null
  sessionRev = 'ABCDEF0123456789'
  await start($)
  const uiDetached = await drawPane($, 'terminal', paneProps(50))
  const detachedTree = await uiDetached.drawn()
  expect(textOf(findKey(detachedTree, 'root-agent'))).toContain(' · @abcdef0')
  expect(findKey(detachedTree, 'session-branch')).toBeUndefined()
  await uiDetached.unmount()

  // Outside a Git repository the Boss top border carries no branch suffix and no ref is drawn
  h.listedCopies = []
  await start($)
  const uiNonGit = await drawPane($, 'terminal', paneProps(50))
  const nonGitTree = await uiNonGit.drawn()
  expect(findKey(nonGitTree, 'session-branch')).toBeUndefined()
  const nonGitBoss = findKey(nonGitTree, 'root-agent')
  expect(cardLines(nonGitBoss)[0]).toMatch(/^╭─+ Boss ─+╮$/)
  expect(textOf(nonGitBoss)).not.toContain('feat/session-branch')
  expect(textOf(nonGitBoss)).not.toContain('@abcdef0')
  await uiNonGit.unmount()
})

test('W-03 Multi-worktree session in main vs linked checkout: Branch row, double-horizontal borders, and worktree branch/SHA/fallback refs', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
    { path: '/repo-detached', vcs: 'git' },
    { path: '/repo-noref', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: '11111112222222', branch: 'feat/wt-slice', defaultBranch: 'main', remote: null }
    }
    if (path.startsWith('/repo-detached')) {
      return { vcs: 'git', root: '/repo-detached', mainRoot: '/repo', revision: 'CAFEBABE12345678', branch: null, defaultBranch: 'main', remote: null }
    }
    if (path.startsWith('/repo-noref')) {
      return { vcs: 'git', root: '/repo-noref', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: null, revision: '00000001111111', branch: 'main', defaultBranch: 'main', remote: null }
  }
  h.usage = {
    rateLimits: [{ kind: 'five_hour', percentUsed: 42, resetsAt: new Date(T + 84 * 60_000).toISOString() }],
  }
  h.agents = [
    makeAgent('same-copy', '/repo/src'),
    makeAgent('wt-branch', '/repo-wt/src', {
      model: 'claude-sonnet-5-5',
      lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' },
    }),
    makeAgent('wt-detached', '/repo-detached/src'),
    makeAgent('wt-noref', '/repo-noref/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(55))
  const tree = await ui.drawn()

  const sameCard = findKey(tree, 'card-same-copy')
  const wtBranchCard = findKey(tree, 'card-wt-branch')
  const wtDetachedCard = findKey(tree, 'card-wt-detached')
  const wtNoRefCard = findKey(tree, 'card-wt-noref')
  const bossCard = findKey(tree, 'root-agent')
  const usageHeader = findKey(tree, 'usage-header')

  expect(findKey(tree, 'session-branch')).toBeUndefined()
  expect(textOf(bossCard)).toContain(' · main')
  expect(textOf(usageHeader)).toContain('5h reset 1h 24m')
  expect(hasStandardBorders(bossCard)).toBe(true)
  expect(textOf(bossCard)).not.toContain('worktree')

  expect(hasStandardBorders(sameCard)).toBe(true)
  expect(textOf(sameCard)).not.toContain(' · main')
  expect(textOf(sameCard)).not.toContain('worktree')

  const wtBranchLines = cardLines(wtBranchCard)
  expect(wtBranchLines).toHaveLength(5)
  expect(hasDoubleBorders(wtBranchCard)).toBe(true)
  // The worktree ref sits on the top border after the title.
  expect(wtBranchLines[0]).toContain(' coder · feat/wt-slice ')
  expect(wtBranchLines[1]).not.toContain('feat/wt-slice')
  expect(hasDimmedText(wtBranchCard, ' · feat/wt-slice')).toBe(true)
  expect(wtBranchLines[4]).toContain('sonnet')
  expect(wtBranchLines[4]).toContain('sonnet 5.5 · high')

  expect(hasDoubleBorders(wtDetachedCard)).toBe(true)
  expect(textOf(wtDetachedCard)).toContain(' · @cafebab')
  expect(hasDimmedText(wtDetachedCard, ' · @cafebab')).toBe(true)

  expect(hasDoubleBorders(wtNoRefCard)).toBe(true)
  expect(textOf(wtNoRefCard)).toContain(WORKTREE_SUFFIX)
  expect(hasDimmedText(wtNoRefCard, WORKTREE_SUFFIX)).toBe(true)
  await ui.unmount()

  // Start session inside /repo-wt instead: Branch header shows feat/wt-slice,
  // wt-branch becomes a normal card, and same-copy (/repo/src) gets ═ border + " · main".
  h.sessionCwd = '/repo-wt/app'
  await start($)
  const ui2 = await drawPane($, 'terminal', paneProps(55))
  const tree2 = await ui2.drawn()
  const sameCard2 = findKey(tree2, 'card-same-copy')
  const wtBranchCard2 = findKey(tree2, 'card-wt-branch')

  expect(findKey(tree2, 'session-branch')).toBeUndefined()
  expect(textOf(findKey(tree2, 'root-agent'))).toContain(' · feat/wt-slice')
  expect(hasDoubleBorders(sameCard2)).toBe(true)
  expect(textOf(sameCard2)).toContain(' · main')
  expect(hasDimmedText(sameCard2, ' · main')).toBe(true)
  expect(hasStandardBorders(wtBranchCard2)).toBe(true)
  expect(textOf(wtBranchCard2)).not.toContain(' · feat/wt-slice')
  await ui2.unmount()
})

test('W-04 Nested roots, similarly prefixed paths, nested unrelated repo, and symlink discrepancy', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo/work', vcs: 'git' },
    { path: '/repo/work/nested-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo/work/unrelated')) {
      return { vcs: 'git', root: '/repo/work/unrelated', mainRoot: '/repo/work/unrelated', revision: null, branch: 'other-repo', defaultBranch: null, remote: null }
    }
    if (path.startsWith('/repo/work/symlink')) {
      return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: 'main', defaultBranch: null, remote: null }
    }
    if (path.startsWith('/repo/work/nested-wt')) {
      return { vcs: 'git', root: '/repo/work/nested-wt', mainRoot: '/repo', revision: null, branch: 'feat/nested', defaultBranch: null, remote: null }
    }
    if (path === '/repo/work' || path.startsWith('/repo/work/')) {
      return { vcs: 'git', root: '/repo/work', mainRoot: '/repo', revision: null, branch: 'feat/work', defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: 'main', defaultBranch: null, remote: null }
  }
  h.agents = [
    makeAgent('a-prefix', '/repo/work-old/src'),
    makeAgent('a-wt', '/repo/work/src'),
    makeAgent('a-nested', '/repo/work/nested-wt/pkg'),
    makeAgent('a-unrelated', '/repo/work/unrelated/src'),
    makeAgent('a-symlink', '/repo/work/symlink/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(55))
  const tree = await ui.drawn()

  const cPrefix = findKey(tree, 'card-a-prefix')
  const cWt = findKey(tree, 'card-a-wt')
  const cNested = findKey(tree, 'card-a-nested')
  const cUnrelated = findKey(tree, 'card-a-unrelated')
  const cSymlink = findKey(tree, 'card-a-symlink')

  expect(hasStandardBorders(cPrefix)).toBe(true)
  expect(textOf(cPrefix)).not.toContain('feat/')

  expect(hasDoubleBorders(cWt)).toBe(true)
  expect(textOf(cWt)).toContain(' · feat/work')

  expect(hasDoubleBorders(cNested)).toBe(true)
  expect(textOf(cNested)).toContain(' · feat/nested')

  expect(hasStandardBorders(cUnrelated)).toBe(true)
  expect(textOf(cUnrelated)).not.toContain('other-repo')

  expect(hasStandardBorders(cSymlink)).toBe(true)
  expect(textOf(cSymlink)).not.toContain(' · main')
  await ui.unmount()
})

test('W-05 Late roster arrival, mid-session git switch at turn.complete, diff-gated invalidation, hot reload, CwdChanged, and stale in-flight refresh', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  let mainBranch = 'main'
  let wtBranch = 'feat/wt-v1'
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: wtBranch, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: mainBranch, defaultBranch: null, remote: null }
  }

  await start($)
  // Spawn happens before the roster includes the new agent.
  await spawn($, 'late-1', 'S1: late')
  const ui = await drawPane($, 'terminal', paneProps(55))
  expect(hasStandardBorders(findKey(await ui.drawn(), 'card-late-1'))).toBe(true)

  // Roster entry arrives before main turn.complete: reconcile refreshes and styles it.
  h.agents = [makeAgent('late-1', '/repo-wt/src')]
  const listBefore = h.listCalls.length
  await completeTurn($, 't-1')
  expect(h.listCalls.length).toBe(listBefore + 1)
  const lateCard1 = findKey(await ui.drawn(), 'card-late-1')
  expect(hasDoubleBorders(lateCard1)).toBe(true)
  expect(textOf(lateCard1)).toContain(' · feat/wt-v1')

  // Unchanged turn.complete in a Git repo makes zero vcs.list calls, re-detects known paths,
  // and does not trigger an extra worktree ui.invalidate when branches did not change.
  const listAfter = h.listCalls.length
  const detectAfter = h.detectCalls.length
  const invBeforeUnchanged = h.invalidations
  await completeTurn($, 't-2')
  expect(h.listCalls.length).toBe(listAfter)
  expect(h.detectCalls.length).toBe(detectAfter + 2)
  expect(h.invalidations).toBe(invBeforeUnchanged)

  // Mid-session git switch (branch changes in-place without CwdChanged): turn.complete updates both refs with zero vcs.list calls.
  mainBranch = 'feat/switched-main'
  wtBranch = 'feat/wt-v2'
  const invBeforeSwitch = h.invalidations
  await completeTurn($, 't-3')
  expect(h.listCalls.length).toBe(listAfter)
  expect(h.invalidations).toBe(invBeforeSwitch + 1)
  const switchedTree = await ui.drawn()
  expect(textOf(findKey(switchedTree, 'root-agent'))).toContain(' · feat/switched-main')
  expect(findKey(switchedTree, 'session-branch')).toBeUndefined()
  expect(textOf(findKey(switchedTree, 'card-late-1'))).toContain(' · feat/wt-v2')

  // Subagent CwdChanged is ignored.
  await emitCwdChanged($, { old_cwd: '/repo/app', new_cwd: '/repo-wt/src', agent_id: 'late-1' })
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).toContain(' · feat/wt-v2')

  // Hot reload rebuilds roster and preserves session Branch and worktree styling.
  await start($)
  const reloadedTree = await ui.drawn()
  expect(textOf(findKey(reloadedTree, 'root-agent'))).toContain(' · feat/switched-main')
  expect(findKey(reloadedTree, 'session-branch')).toBeUndefined()
  expect(hasDoubleBorders(findKey(reloadedTree, 'card-late-1'))).toBe(true)

  // Slow in-flight refresh superseded by main-loop CwdChanged cannot overwrite the newer state.
  const slow = deferred<any>()
  h.listHandler = () => slow.promise
  const pendingSpawn = spawn($, 'late-1', 'S1: slow')

  h.listHandler = undefined
  h.sessionCwd = '/repo-wt/app'
  await emitCwdChanged($, { old_cwd: '/repo/app', new_cwd: '/repo-wt/app' })
  const movedTree = await ui.drawn()
  expect(textOf(findKey(movedTree, 'root-agent'))).toContain(' · feat/wt-v2')
  expect(findKey(movedTree, 'session-branch')).toBeUndefined()
  expect(hasStandardBorders(findKey(movedTree, 'card-late-1'))).toBe(true)

  slow.resolve([{ path: '/repo', vcs: 'git' }, { path: '/repo-wt', vcs: 'git' }])
  await pendingSpawn
  const afterSlowTree = await ui.drawn()
  expect(textOf(findKey(afterSlowTree, 'root-agent'))).toContain(' · feat/wt-v2')
  expect(findKey(afterSlowTree, 'session-branch')).toBeUndefined()
  expect(hasStandardBorders(findKey(afterSlowTree, 'card-late-1'))).toBe(true)

  // Non-Git directory makes zero vcs.list and zero vcs.detect calls on repeated unchanged turn.complete.
  h.listedCopies = []
  h.sessionCwd = '/tmp/non-git'
  await emitCwdChanged($, { old_cwd: '/repo-wt/app', new_cwd: '/tmp/non-git' })
  const nonGitLists = h.listCalls.length
  const nonGitDetects = h.detectCalls.length
  await completeTurn($, 't-4')
  expect(h.listCalls.length).toBe(nonGitLists)
  expect(h.detectCalls.length).toBe(nonGitDetects)
  await ui.unmount()
})

test('W-06 Denied, empty, missing current roster entry, and candidate-isolated lookup failures omit only affected styling', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt1', vcs: 'git' },
    { path: '/repo-wt2', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt1')) throw new Error('candidate denied')
    if (path.startsWith('/repo-wt2')) {
      return { vcs: 'git', root: '/repo-wt2', mainRoot: '/repo', revision: null, branch: 'feat/wt2', defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: 'main', defaultBranch: null, remote: null }
  }
  h.agents = [
    makeAgent('cand-fail', '/repo-wt1/src'),
    makeAgent('cand-ok', '/repo-wt2/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(55))
  const tree = await ui.drawn()
  expect(textOf(findKey(tree, 'root-agent'))).toContain(' · main')
  expect(findKey(tree, 'session-branch')).toBeUndefined()
  expect(hasStandardBorders(findKey(tree, 'card-cand-fail'))).toBe(true)
  expect(hasDoubleBorders(findKey(tree, 'card-cand-ok'))).toBe(true)
  expect(textOf(findKey(tree, 'card-cand-ok'))).toContain(' · feat/wt2')
  await ui.unmount()

  // Missing current roster entry draws with standard border and no worktree text even though its cwd was verified.
  h.agents = []
  const uiMissing = await drawPane($, 'terminal', paneProps(55))
  const missingCard = findKey(await uiMissing.drawn(), 'card-cand-ok')
  expect(hasStandardBorders(missingCard)).toBe(true)
  expect(textOf(missingCard)).not.toContain('feat/wt2')
  await uiMissing.unmount()

  // Session-level failure omits the Boss branch suffix and leaves all cards with standard borders.
  h.agents = [makeAgent('cand-ok', '/repo-wt2/src')]
  h.listDeny = true
  await start($)
  const uiDenied = await drawPane($, 'terminal', paneProps(55))
  const deniedTree = await uiDenied.drawn()
  expect(findKey(deniedTree, 'session-branch')).toBeUndefined()
  expect(cardLines(findKey(deniedTree, 'root-agent'))[0]).toMatch(/^╭─+ Boss ─+╮$/)
  expect(textOf(findKey(deniedTree, 'root-agent'))).not.toContain('main')
  expect(hasStandardBorders(findKey(deniedTree, 'card-cand-ok'))).toBe(true)
  await uiDenied.unmount()
})

test('W-07 Monospaced and fallback truncation tiers, exact-fit boundaries, unestablishable width, and zero VCS calls on redraw', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  let wtBranch: string | null = 'feat/long-branch-name'
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: wtBranch, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: 'main', defaultBranch: null, remote: null }
  }

  // Monospaced card: the worktree ref sits on the top border after the title,
  // " coder · feat/long-branch-name " = 1 + 5 + 24 (" · " + 21 ref chars) + 1 = 31 cells,
  // and the border keeps one ═ on each side, so the card is at least 35 wide
  // -> bodyColumns 35 + LANE (a card is LANE columns narrower than bodyColumns here, the gutter lane).
  h.agents = [
    makeAgent('mono-1', '/repo-wt/src', {
      model: 'claude-sonnet-5-5',
      lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' },
    }),
  ]
  await start($)

  const listAfterStart = h.listCalls.length
  const detectAfterStart = h.detectCalls.length

  // Tier 1: exact full ref fit (35 + LANE bodyColumns -> 35-wide card, one ═ each side)
  const uiFull = await drawPane($, 'terminal', paneProps(35 + LANE))
  const fullCard = findKey(await uiFull.drawn(), 'card-mono-1')
  const fullLines = cardLines(fullCard)
  expect(fullLines).toHaveLength(5)
  expect(hasDoubleBorders(fullCard)).toBe(true)
  expect(fullLines[0]).toBe('╭═ coder · feat/long-branch-name ═╮')
  expect(hasDimmedText(fullCard, ' · feat/long-branch-name')).toBe(true)
  // The status moved to the bottom border; the second row no longer carries the ref.
  expect(fullLines[1]).not.toContain('feat/long-branch-name')
  // The type stays; the level drops last of the right group (no model fits here).
  expect(fullLines[4]).toContain('coder · running')
  expect(fullLines[4]).not.toContain('effort')
  expect(fullLines[4]).toContain(' high ═╯')
  await uiFull.unmount()

  // Tier 2: 1 column short truncates with ellipsis (34 + LANE bodyColumns -> 34-wide card)
  const uiTruncMax = await drawPane($, 'terminal', paneProps(34 + LANE))
  const truncMaxCard = findKey(await uiTruncMax.drawn(), 'card-mono-1')
  const truncMaxLines = cardLines(truncMaxCard)
  expect(hasDoubleBorders(truncMaxCard)).toBe(true)
  expect(truncMaxLines[0]).toBe('╭═ coder · feat/long-branch-na… ═╮')
  expect(hasDimmedText(truncMaxCard, ' · feat/long-branch-na…')).toBe(true)
  expect(truncMaxLines[4]).toContain('coder · running')
  expect(truncMaxLines[4]).not.toContain('effort')
  expect(truncMaxLines[4]).toContain(' high ═╯')
  await uiTruncMax.unmount()

  // Tier 2 minimum boundary: 8 ref chars + ellipsis = 12 cells -> 19-cell title block -> 23-wide card -> 23 + LANE bodyColumns
  const uiTruncMin = await drawPane($, 'terminal', paneProps(23 + LANE))
  const truncMinCard = findKey(await uiTruncMin.drawn(), 'card-mono-1')
  expect(hasDoubleBorders(truncMinCard)).toBe(true)
  expect(cardLines(truncMinCard)[0]).toBe('╭═ coder · feat/lon… ═╮')
  expect(hasDimmedText(truncMinCard, ' · feat/lon…')).toBe(true)
  await uiTruncMin.unmount()

  // Tier 3: 1 column below minimum ref budget omits branch text, while ═ border still marks the worktree
  const uiBorderOnly = await drawPane($, 'terminal', paneProps(22 + LANE))
  const borderOnlyCard = findKey(await uiBorderOnly.drawn(), 'card-mono-1')
  const borderOnlyLines = cardLines(borderOnlyCard)
  expect(borderOnlyLines).toHaveLength(5)
  expect(hasDoubleBorders(borderOnlyCard)).toBe(true)
  expect(borderOnlyLines[0]).toMatch(/^╭═+ coder ═+╮$/)
  expect(borderOnlyLines[0]?.length).toBe(22)
  expect(textOf(borderOnlyCard)).not.toContain('feat/')
  expect(textOf(borderOnlyCard)).not.toContain('worktree')
  await uiBorderOnly.unmount()

  // Repeated renders made zero VCS calls.
  expect(h.listCalls.length).toBe(listAfterStart)
  expect(h.detectCalls.length).toBe(detectAfterStart)

  // Bordered fallback card: "Résumé" (6) + " · coder · running" (18) + " · sonnet 5.5" (13) + " · high" (7) = 44 inside;
  // avail = bodyColumns - LANE - 46 (the card is bodyColumns - LANE wide, 2 border cells and 44 text cells). With branch "feat/long-branch" (16):
  // - Tier 1 full " · wt:feat/long-branch" (22) -> bodyColumns 68 + LANE
  // - Tier 2 min " · wt:feat/lon…" (15) -> bodyColumns 61 + LANE
  // - Tier 3 bare " · wt" (5..14) -> bodyColumns 60 + LANE down to 51 + LANE
  // - Tier 4 omitted (<5) -> bodyColumns 50 + LANE
  wtBranch = 'feat/long-branch'
  h.agents = [
    makeAgent('fb-1', '/repo-wt/src', {
      name: 'Résumé',
      description: '\u{1F600}',
      label: '\u{1F600}',
      model: 'claude-sonnet-5-5',
      lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' },
    }),
    makeAgent('fb-wide', '/repo-wt/src', {
      name: '日本語',
      model: 'claude-sonnet-5-5',
      lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' },
    }),
  ]
  await start($)

  const fbFull = await drawPane($, 'terminal', paneProps(68 + LANE))
  const fbFullTree = await fbFull.drawn()
  const fbFullCard = findKey(fbFullTree, 'card-fb-1')
  expect(textOf(elems(fbFullCard)[0])).toBe('Résumé · coder · running · wt:feat/long-branch · sonnet 5.5 · high')
  expect(hasDimmedText(fbFullCard, ' · wt:feat/long-branch')).toBe(true)
  // Unestablishable wide CJK title omits suffix even at wide width.
  expect(textOf(findKey(fbFullTree, 'card-fb-wide'))).not.toContain('wt')
  await fbFull.unmount()

  const fbTruncMin = await drawPane($, 'terminal', paneProps(61 + LANE))
  const fbTruncMinCard = findKey(await fbTruncMin.drawn(), 'card-fb-1')
  expect(textOf(elems(fbTruncMinCard)[0])).toBe('Résumé · coder · running · wt:feat/lon… · sonnet 5.5 · high')
  expect(hasDimmedText(fbTruncMinCard, ' · wt:feat/lon…')).toBe(true)
  await fbTruncMin.unmount()

  const fbShortUpper = await drawPane($, 'terminal', paneProps(60 + LANE))
  const fbShortUpperCard = findKey(await fbShortUpper.drawn(), 'card-fb-1')
  expect(textOf(elems(fbShortUpperCard)[0])).toBe('Résumé · coder · running · wt · sonnet 5.5 · high')
  expect(hasDimmedText(fbShortUpperCard, WORKTREE_SHORT_SUFFIX)).toBe(true)
  await fbShortUpper.unmount()

  const fbShortLower = await drawPane($, 'terminal', paneProps(51 + LANE))
  expect(textOf(elems(findKey(await fbShortLower.drawn(), 'card-fb-1'))[0])).toBe(
    'Résumé · coder · running · wt · sonnet 5.5 · high',
  )
  await fbShortLower.unmount()

  const fbOmitted = await drawPane($, 'terminal', paneProps(50 + LANE))
  expect(textOf(elems(findKey(await fbOmitted.drawn(), 'card-fb-1'))[0])).toBe(
    'Résumé · coder · running · sonnet 5.5 · high',
  )
  await fbOmitted.unmount()

  // Pure helper boundary assertions
  expect(monoStatusRow('coder · running', 27, { ref: 'feat/long-branch' })).toEqual({
    status: 'coder · running',
    worktree: ' · feat/lon…',
    pad: '',
  })
  expect(monoStatusRow('coder · running', 26, { ref: 'feat/long-branch' })).toEqual({
    status: 'coder · running',
    pad: '           ',
  })
  expect(monoStatusRow('coder · running', 26, {})).toEqual({
    status: 'coder · running',
    worktree: WORKTREE_SUFFIX,
    pad: '',
  })
  expect(
    fallbackWorktreeSuffix(61, ['Résumé', ' · coder · running', ' · sonnet 5.5', ' · high'], {
      ref: 'feat/long-branch',
    }),
  ).toBe(' · wt:feat/lon…')
  expect(
    fallbackWorktreeSuffix(51, ['Résumé', ' · coder · running', ' · sonnet 5.5', ' · high'], {
      ref: 'feat/long-branch',
    }),
  ).toBe(WORKTREE_SHORT_SUFFIX)
  expect(
    fallbackWorktreeSuffix(50, ['Résumé', ' · coder · running', ' · sonnet 5.5', ' · high'], {
      ref: 'feat/long-branch',
    }),
  ).toBe('')
})

const SESSION_COPY = { vcs: 'git', root: '/repo', mainRoot: null, revision: null, branch: 'feat/recovered', defaultBranch: 'main', remote: null }

test('B-287 row 1: a vcs.list rejection at session start is retried on the next turn.complete and the branch is then shown', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [{ path: '/repo', vcs: 'git' }]
  h.detectHandler = () => SESSION_COPY
  let failNext = true
  h.listHandler = () => {
    if (failNext) {
      failNext = false
      throw new Error('vcs list transient failure')
    }
    return h.listedCopies.slice()
  }

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(50))
  expect(textOf(findKey(await ui.drawn(), 'root-agent'))).not.toContain('feat/recovered')
  const listAfterStart = h.listCalls.length

  await completeTurn($, 't-1')
  expect(h.listCalls.length).toBe(listAfterStart + 1)
  expect(textOf(findKey(await ui.drawn(), 'root-agent'))).toContain(' · feat/recovered')

  // Once recovered, the repo is cached: later reconciles re-detect but make no further vcs.list call.
  const listAfterRecovery = h.listCalls.length
  await completeTurn($, 't-2')
  expect(h.listCalls.length).toBe(listAfterRecovery)
  expect(textOf(findKey(await ui.drawn(), 'root-agent'))).toContain(' · feat/recovered')
  await ui.unmount()
})

test('B-287 row 2: a vcs.detect that yields undefined for the session after a root is found is retried on the next turn.complete', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [{ path: '/repo', vcs: 'git' }]
  let detectFails = true
  h.detectHandler = () => {
    if (detectFails) {
      detectFails = false
      throw new Error('transient')
    }
    return SESSION_COPY
  }

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(50))
  expect(h.detectCalls).toEqual(['/repo/app'])
  expect(textOf(findKey(await ui.drawn(), 'root-agent'))).not.toContain('feat/recovered')

  await completeTurn($, 't-1')
  expect(h.detectCalls.length).toBe(2)
  expect(textOf(findKey(await ui.drawn(), 'root-agent'))).toContain(' · feat/recovered')
  await ui.unmount()
})

test('B-288 row 1: a genuine non-git repository (vcs.list returns []) makes zero further VCS calls on later turn.complete reconciles', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = []

  await start($)
  expect(h.listCalls).toEqual(['/repo/app'])
  const listAfterStart = h.listCalls.length
  const detectAfterStart = h.detectCalls.length

  await completeTurn($, 't-1')
  await completeTurn($, 't-2')
  expect(h.listCalls.length).toBe(listAfterStart)
  expect(h.detectCalls.length).toBe(detectAfterStart)

  const ui = await drawPane($, 'terminal', paneProps(50))
  expect(cardLines(findKey(await ui.drawn(), 'root-agent'))[0]).toMatch(/^╭─+ Boss ─+╮$/)
  await ui.unmount()
})

test('B-288 row 2: a listing with no root matching the session cwd is cached and makes zero further VCS calls on later turn.complete reconciles', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [{ path: '/elsewhere', vcs: 'git' }]

  await start($)
  expect(h.listCalls).toEqual(['/repo/app'])
  const listAfterStart = h.listCalls.length
  const detectAfterStart = h.detectCalls.length

  await completeTurn($, 't-1')
  await completeTurn($, 't-2')
  expect(h.listCalls.length).toBe(listAfterStart)
  expect(h.detectCalls.length).toBe(detectAfterStart)
})
