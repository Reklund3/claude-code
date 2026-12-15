// Native pane tests: the session branch moves onto the Boss card.
//
// Written before the Boss suffix is wired. The branch is drawn as a dimmed
// ` · <ref>` after the title on the top border of the Boss card (key
// "root-agent"), e.g. `╭──── Boss · feat/x ────╮`. The card has no status row:
// row 2 is the bottom border, whose left group carries the status (and the
// agent type only when one is known). The `Root agent <label>` row and the
// `Branch <ref>` row (key "session-branch") above the card are gone. The agent
// label then lives only on the status line.
//
// The session branch comes from the engine's `vcs.list` / `vcs.detect` stubs,
// set up the way worktree.test.tsx does it: the session cwd is listed as a Git
// copy and `vcs.detect` answers its branch and revision.
//
// Doubles used by every test (see `bossHarness`):
//   - `h.listedCopies` is what `$.vcs.list` answers; empty means "not a Git repo";
//   - `h.sessionBranch` / `h.sessionRev` are what `$.vcs.detect` answers for the
//     session directory;
//   - `ui.status` is recorded in `h.statuses`, so `h.lastStatus()` is the status line.
import { expect, test } from 'claude-code/testing'
import { baseHarness, drawPane, findKey, paneProps, start, textOf } from './harness'

function bossHarness($: any, on: any) {
  const h = baseHarness($, on)
  h.sessionCwd = '/repo/app'
  h.listedCopies = [{ path: '/repo', vcs: 'git' }] as any[]
  h.listDeny = false
  h.sessionBranch = 'feat/session-branch' as string | null
  h.sessionRev = '9f8e7d6c5b4a3210' as string | null

  on('ui.status', (_: any, e: any) => {
    h.statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.usage', () => ({ deny: 'usage unavailable' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.cwd', () => ({ value: h.sessionCwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('agent.list', () => ({ value: [] }))
  on('agent.spawn', () => ({ deny: 'no' }))
  on('turn.complete', () => ({ text: 'engine reply' }))
  on('classic.CwdChanged', () => ({}))
  on('vcs.list', async () => {
    if (h.listDeny) throw new Error('vcs list denied')

    return h.listedCopies.slice()
  })
  on('vcs.detect', async () => ({
    vcs: 'git',
    root: '/repo',
    mainRoot: null,
    revision: h.sessionRev,
    branch: h.sessionBranch,
    defaultBranch: 'main',
    remote: null,
  }))

  return h
}

function cardLines(card: any): string[] {
  return textOf(card).split('\n')
}

// True when `target` sits inside a dimColor Text (or one of its descendants).
function hasDimmedText(node: any, target: string, inheritedDim = false): boolean {
  if (typeof node === 'string') return inheritedDim && node.includes(target)
  if (!node || typeof node !== 'object') return false
  const dim = inheritedDim || node.props?.dimColor === true
  for (const kid of Array.isArray(node.children) ? node.children : []) {
    if (hasDimmedText(kid, target, dim)) return true
  }

  return false
}

async function drawTree($: any, columns: number) {
  const ui = await drawPane($, 'terminal', paneProps(columns))
  const tree = await ui.drawn()
  await ui.unmount()

  return tree
}

// Scenario: The branch appears on the Boss card                          (B-03)
test('B-03 The session branch appears on the Boss card, and a detached HEAD shows @<sha7>', async ($, on) => {
  const h = bossHarness($, on)
  await start($)

  const tree = await drawTree($, 50)
  const boss = findKey(tree, 'root-agent')
  expect(boss).toBeDefined()
  expect(textOf(boss)).toContain(' · feat/session-branch')
  // The branch sits on the top border after the title; the second row is the
  // bottom border, with the status at its left (no agent type: the status alone).
  expect(cardLines(boss)[0]).toContain(' Boss · feat/session-branch ')
  expect(cardLines(boss)[1]).not.toContain('feat/session-branch')
  expect(cardLines(boss)[1]?.slice(0, 10)).toBe('╰─ idle ──')
  expect(hasDimmedText(boss, ' · feat/session-branch')).toBe(true)

  // Detached HEAD: no branch, a revision only.
  h.sessionBranch = null
  h.sessionRev = 'ABCDEF0123456789'
  await start($)
  const detached = await drawTree($, 50)
  const bossDetached = findKey(detached, 'root-agent')
  expect(textOf(bossDetached)).toContain(' · @abcdef0')
  expect(cardLines(bossDetached)[0]).toContain(' Boss · @abcdef0 ')
  expect(hasDimmedText(bossDetached, ' · @abcdef0')).toBe(true)
})

// Scenario: No branch, no suffix                                          (B-04)
test('B-04 With no branch there is no suffix on the Boss top border and no session-branch key', async ($, on) => {
  const h = bossHarness($, on)
  h.listedCopies = []
  await start($)

  const tree = await drawTree($, 50)
  const boss = findKey(tree, 'root-agent')
  expect(boss).toBeDefined()
  expect(cardLines(boss)[0]).toContain(' Boss ')
  expect(cardLines(boss)[0]).not.toContain(' · ')
  expect(cardLines(boss)[1]).toContain('idle')
  expect(findKey(tree, 'session-branch')).toBeUndefined()

  // A refused vcs.list leaves the session without a branch the same way.
  h.listedCopies = [{ path: '/repo', vcs: 'git' }]
  h.listDeny = true
  await start($)
  const denied = await drawTree($, 50)
  expect(cardLines(findKey(denied, 'root-agent'))[0]).not.toContain(' · ')
  expect(cardLines(findKey(denied, 'root-agent'))[1]).toContain('idle')
  expect(findKey(denied, 'session-branch')).toBeUndefined()
})

// Scenario: A narrow monospaced Boss card truncates the branch            (B-05)
test('B-05 A narrow mono Boss card truncates the branch with an ellipsis', async ($, on) => {
  const h = bossHarness($, on)
  h.sessionBranch = 'feat/very-long-branch-name-for-truncation'
  await start($)

  // 30 columns: inside 28. The top border keeps one dash on each side, so the
  // title block " Boss<suffix> " holds at most 26 cells: 6 for " Boss " leaves 20 for
  // " · <ref>": 16 branch characters and the ellipsis.
  const tree = await drawTree($, 30)
  const boss = findKey(tree, 'root-agent')
  const lines = cardLines(boss)
  expect(lines[0]).toContain(' · feat/very-long-b…')
  expect(textOf(boss)).not.toContain('feat/very-long-branch-name-for-truncation')
  expect(hasDimmedText(boss, ' · feat/very-long-b…')).toBe(true)
  expect(lines[0]).toBe('╭─ Boss · feat/very-long-b… ─╮')
  expect(lines[1]?.length).toBe(lines[0]?.length)
})

// Scenario: A fallback Boss card with a non-ASCII agent_type              (B-06)
test('B-06 A fallback Boss card (non-ASCII agent_type) shows no branch suffix', async ($, on) => {
  bossHarness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: '日本語' })

  const tree = await drawTree($, 60)
  const boss = findKey(tree, 'root-agent')
  expect(boss).toBeDefined()
  // The fallback card is chosen: a bordered row with the name, not the mono card.
  expect(textOf(boss)).toContain('日本語')
  expect(boss.props?.mono).not.toBe(true)
  expect(textOf(boss)).toContain('idle')
  expect(textOf(boss)).not.toContain('feat/session-branch')
  expect(textOf(boss)).not.toContain(' · ')
})

test('B-06 The branch rows are gone beside a fallback Boss card (non-ASCII agent_type)', async ($, on) => {
  bossHarness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: '日本語' })

  const tree = await drawTree($, 60)
  expect(findKey(tree, 'session-branch')).toBeUndefined()
  expect(textOf(tree)).not.toContain('Root agent')
  expect(textOf(tree)).not.toContain('Branch')
  expect(textOf(tree)).not.toContain('feat/session-branch')
})

// Scenario: The Root agent and Branch rows are removed                    (B-07)
test('B-07 No "Root agent" text and no session-branch key anywhere in the pane', async ($, on) => {
  const h = bossHarness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: 'my session' })

  // With a branch.
  const withBranch = await drawTree($, 50)
  expect(textOf(withBranch)).not.toContain('Root agent')
  expect(findKey(withBranch, 'session-branch')).toBeUndefined()
  expect(textOf(withBranch)).not.toMatch(/Branch /)

  // Detached HEAD.
  h.sessionBranch = null
  h.sessionRev = 'ABCDEF0123456789'
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: 'my session' })
  const detached = await drawTree($, 50)
  expect(textOf(detached)).not.toContain('Root agent')
  expect(findKey(detached, 'session-branch')).toBeUndefined()

  // Outside a Git repository.
  h.listedCopies = []
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: 'my session' })
  const nonGit = await drawTree($, 50)
  expect(textOf(nonGit)).not.toContain('Root agent')
  expect(findKey(nonGit, 'session-branch')).toBeUndefined()
})

test('B-07 The Session name row stays', async ($, on) => {
  bossHarness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss', session_title: 'my session' })

  const tree = await drawTree($, 50)
  expect(textOf(tree)).toContain('Session name')
  expect(textOf(tree)).toContain('my session')
})

// Scenario: The agent label lives only on the status line                 (B-08)
test('B-08 The agent label lives on the status line, not in a pane row', async ($, on) => {
  const h = bossHarness($, on)
  await start($)
  await $.classic.SessionStart({ source: 'startup', agent_type: 'boss' })

  expect(h.lastStatus()).toContain('agent boss')
  const tree = await drawTree($, 50)
  expect(textOf(tree)).not.toContain('Root agent')
})

test('B-08 "(no agent)" appears on the status line only, not in the pane', async ($, on) => {
  const h = bossHarness($, on)
  h.agentType = undefined
  await start($)
  await $.classic.SessionStart({ source: 'startup' })

  expect(h.lastStatus()).toContain('agent (no agent)')
  const tree = await drawTree($, 50)
  expect(textOf(tree)).not.toContain('(no agent)')
  expect(textOf(tree)).not.toContain('Root agent')
})
