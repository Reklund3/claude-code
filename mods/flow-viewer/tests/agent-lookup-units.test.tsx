// Unit tests for the bundled agent-file lookup helper (B-243, spec M6).
// This file imports it statically from '../hooks/register':
//   bundledAgentDirectory(root: unknown): string | undefined
// Contract: undefined unless `root` is a string; trailing '/' and '\' are stripped, the
// rest is split on runs of '/' or '\'; the answer is `${root}/../../agents` (root as given,
// trailing separators stripped) only when there are at least 3 segments and the last two
// are exactly `mods` and `flow-viewer` (case-sensitive); otherwise undefined. No filesystem
// check. Expected values are written out by hand, none is computed with the code under test.
//
// The function is pure, so the file needs no harness. A dynamic import() is not an
// alternative to the static import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { bundledAgentDirectory } from '../hooks/register'

type Row = { row: number; shown: string; root: unknown; answer: string | undefined }

const ROWS: Row[] = [
  { row: 1, shown: 'a mods/flow-viewer checkout', root: '/u/repo/mods/flow-viewer', answer: '/u/repo/mods/flow-viewer/../../agents' },
  { row: 2, shown: 'a mods/flow-viewer checkout with a trailing slash', root: '/u/repo/mods/flow-viewer/', answer: '/u/repo/mods/flow-viewer/../../agents' },
  { row: 3, shown: 'a Windows-separator checkout (backslashes kept, joined with /)', root: 'C:\\u\\repo\\mods\\flow-viewer', answer: 'C:\\u\\repo\\mods\\flow-viewer/../../agents' },
  { row: 4, shown: 'an installed plugin cache path with a version folder', root: '/home/u/.claude/plugins/cache/mkt/flow-viewer/1.2.0', answer: undefined },
  { row: 5, shown: 'an installed plugin cache path without the version folder', root: '/home/u/.claude/plugins/cache/mkt/flow-viewer', answer: undefined },
  { row: 6, shown: 'flow-viewer directly under /opt', root: '/opt/flow-viewer', answer: undefined },
  { row: 7, shown: 'a flow-viewer-fork folder (last segment is not exactly flow-viewer)', root: '/u/repo/mods/flow-viewer-fork', answer: undefined },
  { row: 8, shown: 'Mods with a capital M (segment names are case-sensitive)', root: '/u/repo/Mods/flow-viewer', answer: undefined },
  { row: 9, shown: 'only two segments (mods/flow-viewer)', root: 'mods/flow-viewer', answer: undefined },
  { row: 10, shown: 'the empty string', root: '', answer: undefined },
  { row: 11, shown: 'a single segment (builtin)', root: 'builtin', answer: undefined },
  { row: 12, shown: 'a root that is not a string (42)', root: 42, answer: undefined },
]

ROWS.forEach((r) => {
  test(`B-243 row ${r.row}: ${r.shown} -> ${r.answer === undefined ? 'undefined' : r.answer}`, () => {
    expect(bundledAgentDirectory(r.root)).toBe(r.answer)
  })
})
