// Native acceptance and unit tests for the agent worktree indicator
// (Section 19 of flow-viewer-later-phases-2026-12-06.md).
import { expect, mock, test } from 'claude-code/testing'
import { baseHarness, drawPane, elems, findKey, paneProps, start, textOf } from './harness'
import {
  WORKTREE_SUFFIX,
  fallbackWorktreeSuffix,
  isPathAtOrUnder,
  matchDeepestRoot,
  monoStatusRow,
  normalizePath,
  uniqueGitRoots,
} from './worktree'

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

test('W-01 Path normalization and whole-component deepest root matching', () => {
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
})

test('W-02 Session in main checkout vs linked checkout badges only different verified copy and leaves Boss and usage untouched', async ($, on) => {
  const h = worktreeHarness($, on)
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: null, revision: null, branch: null, defaultBranch: null, remote: null }
  }
  h.usage = {
    rateLimits: [{ kind: 'five_hour', percentUsed: 42, resetsAt: new Date(T + 84 * 60_000).toISOString() }],
  }
  h.agents = [
    makeAgent('same-copy', '/repo/src'),
    makeAgent('other-copy', '/repo-wt/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(50))
  const tree = await ui.drawn()

  const sameCard = findKey(tree, 'card-same-copy')
  const otherCard = findKey(tree, 'card-other-copy')
  const bossCard = findKey(tree, 'root-agent')
  const usageHeader = findKey(tree, 'usage-header')

  expect(textOf(sameCard)).not.toContain('worktree')
  expect(textOf(otherCard)).toContain(WORKTREE_SUFFIX)
  expect(hasDimmedText(otherCard, WORKTREE_SUFFIX)).toBe(true)
  expect(textOf(bossCard)).not.toContain('worktree')
  expect(textOf(usageHeader)).toContain('5h reset 1h 24m')
  await ui.unmount()

  // Start session inside the linked worktree instead: agent in main checkout gets the badge.
  h.sessionCwd = '/repo-wt/app'
  await start($)
  const ui2 = await drawPane($, 'terminal', paneProps(50))
  const tree2 = await ui2.drawn()
  expect(textOf(findKey(tree2, 'card-same-copy'))).toContain(WORKTREE_SUFFIX)
  expect(textOf(findKey(tree2, 'card-other-copy'))).not.toContain('worktree')
  await ui2.unmount()
})

test('W-03 Nested roots, similarly prefixed paths, nested unrelated repo, and symlink discrepancy', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo/work', vcs: 'git' },
    { path: '/repo/work/nested-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo/work/unrelated')) {
      return { vcs: 'git', root: '/repo/work/unrelated', mainRoot: '/repo/work/unrelated', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    if (path.startsWith('/repo/work/symlink')) {
      return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    if (path.startsWith('/repo/work/nested-wt')) {
      return { vcs: 'git', root: '/repo/work/nested-wt', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    if (path === '/repo/work' || path.startsWith('/repo/work/')) {
      return { vcs: 'git', root: '/repo/work', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
  }
  h.agents = [
    makeAgent('a-prefix', '/repo/work-old/src'),
    makeAgent('a-wt', '/repo/work/src'),
    makeAgent('a-nested', '/repo/work/nested-wt/pkg'),
    makeAgent('a-unrelated', '/repo/work/unrelated/src'),
    makeAgent('a-symlink', '/repo/work/symlink/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(50))
  const tree = await ui.drawn()

  expect(textOf(findKey(tree, 'card-a-prefix'))).not.toContain('worktree')
  expect(textOf(findKey(tree, 'card-a-wt'))).toContain(WORKTREE_SUFFIX)
  expect(textOf(findKey(tree, 'card-a-nested'))).toContain(WORKTREE_SUFFIX)
  expect(textOf(findKey(tree, 'card-a-unrelated'))).not.toContain('worktree')
  expect(textOf(findKey(tree, 'card-a-symlink'))).not.toContain('worktree')
  await ui.unmount()
})

test('W-04 Late roster arrival, reconcile zero-VCS repeat, hot reload, CwdChanged, and stale in-flight refresh', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
  }

  await start($)
  // Spawn happens before the roster includes the new agent.
  await spawn($, 'late-1', 'S1: late')
  const ui = await drawPane($, 'terminal', paneProps(50))
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).not.toContain('worktree')

  // Roster entry arrives before main turn.complete: reconcile refreshes and badges it.
  h.agents = [makeAgent('late-1', '/repo-wt/src')]
  const listBefore = h.listCalls.length
  await completeTurn($, 't-1')
  expect(h.listCalls.length).toBe(listBefore + 1)
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).toContain(WORKTREE_SUFFIX)

  // Another turn.complete with unchanged directory and roster makes zero VCS calls.
  const listAfter = h.listCalls.length
  const detectAfter = h.detectCalls.length
  await completeTurn($, 't-2')
  expect(h.listCalls.length).toBe(listAfter)
  expect(h.detectCalls.length).toBe(detectAfter)

  // Subagent CwdChanged is ignored.
  await emitCwdChanged($, { old_cwd: '/repo/app', new_cwd: '/repo-wt/src', agent_id: 'late-1' })
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).toContain(WORKTREE_SUFFIX)

  // Hot reload rebuilds roster and preserves the badge.
  await start($)
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).toContain(WORKTREE_SUFFIX)

  // Slow in-flight refresh superseded by main-loop CwdChanged cannot overwrite the newer state.
  const slow = deferred<any>()
  h.listHandler = () => slow.promise
  const pendingSpawn = spawn($, 'late-1', 'S1: slow')

  h.listHandler = undefined
  h.sessionCwd = '/repo-wt/app'
  await emitCwdChanged($, { old_cwd: '/repo/app', new_cwd: '/repo-wt/app' })
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).not.toContain('worktree')

  slow.resolve([{ path: '/repo', vcs: 'git' }, { path: '/repo-wt', vcs: 'git' }])
  await pendingSpawn
  expect(textOf(findKey(await ui.drawn(), 'card-late-1'))).not.toContain('worktree')
  await ui.unmount()
})

test('W-05 Denied, empty, <2 roots, and candidate-isolated lookup failures omit only affected badges', async ($, on) => {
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
      return { vcs: 'git', root: '/repo-wt2', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
  }
  h.agents = [
    makeAgent('cand-fail', '/repo-wt1/src'),
    makeAgent('cand-ok', '/repo-wt2/src'),
  ]

  await start($)
  const ui = await drawPane($, 'terminal', paneProps(50))
  const tree = await ui.drawn()
  expect(textOf(findKey(tree, 'card-cand-fail'))).not.toContain('worktree')
  expect(textOf(findKey(tree, 'card-cand-ok'))).toContain(WORKTREE_SUFFIX)
  await ui.unmount()

  // Missing current roster entry draws without the badge even though its cwd was verified.
  h.agents = []
  const uiMissing = await drawPane($, 'terminal', paneProps(50))
  expect(textOf(findKey(await uiMissing.drawn(), 'card-cand-ok'))).not.toContain('worktree')
  await uiMissing.unmount()

  // Session-level failure leaves all cards unlabelled.
  h.agents = [makeAgent('cand-ok', '/repo-wt2/src')]
  h.listDeny = true
  await start($)
  const uiDenied = await drawPane($, 'terminal', paneProps(50))
  expect(textOf(findKey(await uiDenied.drawn(), 'card-cand-ok'))).not.toContain('worktree')
  await uiDenied.unmount()
})

test('W-06 Monospaced and fallback cards: exact fit, 1 column short, unestablishable width, and zero VCS calls on redraw', async ($, on) => {
  const h = worktreeHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [
    { path: '/repo', vcs: 'git' },
    { path: '/repo-wt', vcs: 'git' },
  ]
  h.detectHandler = (path: string) => {
    if (path.startsWith('/repo-wt')) {
      return { vcs: 'git', root: '/repo-wt', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
    }
    return { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: null, branch: null, defaultBranch: null, remote: null }
  }

  // Monospaced card: row1 = "Coder · running" (15) + " · worktree" (11) = 26 cells -> card width 30 -> bodyColumns 33.
  h.agents = [
    makeAgent('mono-1', '/repo-wt/src', { model: 'claude-sonnet-5-5', lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' } }),
  ]
  await start($)

  const listAfterStart = h.listCalls.length
  const detectAfterStart = h.detectCalls.length

  const uiExact = await drawPane($, 'terminal', paneProps(33))
  const exactCard = findKey(await uiExact.drawn(), 'card-mono-1')
  const exactLines = cardLines(exactCard)
  expect(exactLines).toHaveLength(5)
  expect(exactLines[1]).toBe('│ coder · running · worktree │')
  expect(hasDimmedText(exactCard, WORKTREE_SUFFIX)).toBe(true)
  expect(exactLines[4]).toContain('sonnet')
  expect(exactLines[4]).toContain('effort high')
  await uiExact.unmount()

  const uiShort = await drawPane($, 'terminal', paneProps(32))
  const shortCard = findKey(await uiShort.drawn(), 'card-mono-1')
  const shortLines = cardLines(shortCard)
  expect(shortLines).toHaveLength(5)
  expect(shortLines[1]).not.toContain('worktree')
  expect(shortLines[1]).toBe('│ coder · running           │')
  expect(shortLines[4]).toContain('effort high')
  await uiShort.unmount()

  // Repeated renders made zero VCS calls.
  expect(h.listCalls.length).toBe(listAfterStart)
  expect(h.detectCalls.length).toBe(detectAfterStart)

  // Bordered fallback card: name "Résumé" (6) + " · coder · running" (18) + " · sonnet 5.5" (13) + " · effort high" (14) = 51;
  // + " · worktree" (11) = 62 inside -> card width 64 -> bodyColumns 67.
  h.agents = [
    makeAgent('fb-1', '/repo-wt/src', { name: 'Résumé', model: 'claude-sonnet-5-5', lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' } }),
    makeAgent('fb-wide', '/repo-wt/src', { name: '日本語', model: 'claude-sonnet-5-5', lastRequest: { at: T, model: 'claude-sonnet-5-5', effort: 'high' } }),
  ]
  await start($)

  const fbExact = await drawPane($, 'terminal', paneProps(67))
  const fbExactTree = await fbExact.drawn()
  const fbExactCard = findKey(fbExactTree, 'card-fb-1')
  const fbRow1 = textOf(elems(fbExactCard)[0])
  expect(fbRow1).toBe('Résumé · coder · running · worktree · sonnet 5.5 · effort high')
  expect(hasDimmedText(fbExactCard, WORKTREE_SUFFIX)).toBe(true)
  // Unestablishable wide title omits suffix even at wide width.
  expect(textOf(findKey(fbExactTree, 'card-fb-wide'))).not.toContain('worktree')
  await fbExact.unmount()

  const fbShort = await drawPane($, 'terminal', paneProps(66))
  const fbShortCard = findKey(await fbShort.drawn(), 'card-fb-1')
  const fbShortRow1 = textOf(elems(fbShortCard)[0])
  expect(fbShortRow1).toBe('Résumé · coder · running · sonnet 5.5 · effort high')
  await fbShort.unmount()

  // Pure helper boundary assertions
  expect(monoStatusRow('Coder · running', 26, true)).toEqual({ status: 'Coder · running', worktree: WORKTREE_SUFFIX, pad: '' })
  expect(monoStatusRow('Coder · running', 25, true)).toEqual({ status: 'Coder · running          ', pad: '' })
  expect(fallbackWorktreeSuffix(56, ['Résumé', ' · running', ' · sonnet 5.5', ' · effort high'], true)).toBe(WORKTREE_SUFFIX)
  expect(fallbackWorktreeSuffix(55, ['Résumé', ' · running', ' · sonnet 5.5', ' · effort high'], true)).toBe('')
})
