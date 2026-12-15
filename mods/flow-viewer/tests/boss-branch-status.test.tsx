// Input-space tests for the two Boss-row branch helpers in hooks/worktree.ts:
// bossStatusRow (the framed Boss row) and fallbackBossBranchSuffix (the plain
// fallback row). One test per case; the label of every case (class and
// boundary) is in the test name, so a failing case shows in the runner output.
//
// Every expected value below is worked out by hand from the tier rules, not by
// calling the implementation's formula. For the status 'working' (7 cells):
//   - the row keeps 1 cell of padding inside each border, so the branch gets
//     avail = inside - 2 - 7 cells, counting its ' · ' lead;
//   - the full ref fits when ' · ' + ref <= avail;
//   - one column short, a prefix of (avail - 4) characters plus '…' is shown,
//     but only when that prefix is at least 8 characters (avail >= 12) and the
//     ref is longer than 8 characters;
//   - otherwise the status alone is centered, the odd cell going right.
import { expect, test } from 'claude-code/testing'
import { MIN_TRUNCATED_REF_CHARS, bossStatusRow, fallbackBossBranchSuffix } from '../hooks/worktree'

const STATUS = 'working' // 7 cells
const REF = 'feature/login' // 13 cells; ' · feature/login' is 16 cells

type Shown = { branch: string; left: number; right: number }
type StatusRow = {
  label: string
  status?: string
  inside: number
  ref: string | undefined
  // The status alone, centered with these pad lengths.
  alone?: { left: number; right: number }
  // The status plus this branch text, with these pad lengths.
  shown?: Shown
}

const BOSS_ROWS: StatusRow[] = [
  // ---- full ref fits ----
  { label: 'full ref, exact fit: avail 16 = suffix 16 (inside 25)', inside: 25, ref: REF, shown: { branch: ' · feature/login', left: 1, right: 1 } },
  { label: 'full ref, one column wider than the exact fit (inside 26), odd cell goes right', inside: 26, ref: REF, shown: { branch: ' · feature/login', left: 1, right: 2 } },
  { label: 'full ref, wide row (inside 40)', inside: 40, ref: REF, shown: { branch: ' · feature/login', left: 8, right: 9 } },
  { label: 'full ref, Latin-1 letters are established cells (inside 29)', inside: 29, ref: 'résumé-fix', shown: { branch: ' · résumé-fix', left: 4, right: 5 } },

  // ---- one column short: a prefix plus an ellipsis ----
  { label: 'truncated, one column short of the exact fit: prefix 11 (inside 24)', inside: 24, ref: REF, shown: { branch: ' · feature/log…', left: 1, right: 1 } },
  { label: 'truncated, prefix 9 (inside 22)', inside: 22, ref: REF, shown: { branch: ' · feature/l…', left: 1, right: 1 } },
  { label: 'truncated, minimum prefix boundary: prefix exactly 8 (inside 21)', inside: 21, ref: REF, shown: { branch: ' · feature/…', left: 1, right: 1 } },
  { label: 'truncated, 10-char ref at its first short column: prefix 8 (inside 21)', inside: 21, ref: 'abcdefghij', shown: { branch: ' · abcdefgh…', left: 1, right: 1 } },

  // ---- too narrow for a prefix of 8: the status alone ----
  { label: 'too narrow, one past the minimum prefix: prefix would be 7 (inside 20)', inside: 20, ref: REF, alone: { left: 6, right: 7 } },
  { label: 'too narrow, avail 1 (inside 10)', inside: 10, ref: REF, alone: { left: 1, right: 2 } },
  { label: 'too narrow, avail 0 (inside 9)', inside: 9, ref: REF, alone: { left: 1, right: 1 } },
  { label: 'too narrow, avail -1 (inside 8)', inside: 8, ref: REF, alone: { left: 0, right: 1 } },

  // ---- short refs: no ellipsis tier (ref must be longer than 8) ----
  { label: '8-char ref, exact fit: avail 11 = suffix 11 (inside 20)', inside: 20, ref: 'abcdefgh', shown: { branch: ' · abcdefgh', left: 1, right: 1 } },
  { label: '8-char ref, one column short: never truncated (inside 19)', inside: 19, ref: 'abcdefgh', alone: { left: 6, right: 6 } },
  { label: '9-char ref, exact fit: avail 12 = suffix 12 (inside 21)', inside: 21, ref: 'abcdefghi', shown: { branch: ' · abcdefghi', left: 1, right: 1 } },
  { label: '9-char ref, one column short: a prefix of 7 is below the minimum (inside 20)', inside: 20, ref: 'abcdefghi', alone: { left: 6, right: 7 } },

  // ---- inside <= status length ----
  { label: 'inside equals the status length (7)', inside: 7, ref: REF, alone: { left: 0, right: 0 } },
  { label: 'inside narrower than the status (3)', inside: 3, ref: REF, alone: { left: 0, right: 0 } },
  { label: 'inside zero', inside: 0, ref: REF, alone: { left: 0, right: 0 } },
  { label: 'inside negative (-5)', inside: -5, ref: REF, alone: { left: 0, right: 0 } },

  // ---- no branch: today's centering (regression guard) ----
  { label: 'no branch (undefined), even space (inside 25)', inside: 25, ref: undefined, alone: { left: 9, right: 9 } },
  { label: 'no branch (undefined), odd space goes right (inside 26)', inside: 26, ref: undefined, alone: { left: 9, right: 10 } },
  { label: 'no branch (empty string), even space (inside 25)', inside: 25, ref: '', alone: { left: 9, right: 9 } },
  { label: 'no branch (empty string), odd space goes right (inside 26)', inside: 26, ref: '', alone: { left: 9, right: 10 } },
  { label: 'no branch, inside equals the status length', inside: 7, ref: undefined, alone: { left: 0, right: 0 } },

  // ---- non-ASCII parts: the status alone, no branch field ----
  { label: 'non-ASCII branch (CJK) where the full ref would fit (inside 40)', inside: 40, ref: 'feat/日本語', alone: { left: 16, right: 17 } },
  { label: 'non-ASCII branch (arrow) where the full ref would fit (inside 40)', inside: 40, ref: 'a→b', alone: { left: 16, right: 17 } },
  { label: 'non-ASCII status (check mark) where the full ref would fit (inside 40)', status: 'ready ✓', inside: 40, ref: REF, alone: { left: 16, right: 17 } },
]

BOSS_ROWS.forEach(({ label, status = STATUS, inside, ref, alone, shown }, at) => {
  test(`bossStatusRow case ${at + 1}: ${label}`, () => {
    const got = bossStatusRow(status, inside, ref)

    if (shown) {
      expect(got).toEqual({
        leftPad: ' '.repeat(shown.left),
        status,
        branch: shown.branch,
        rightPad: ' '.repeat(shown.right),
      })
      // The whole row spans the inside width exactly.
      expect(got.leftPad.length + got.status.length + (got.branch ?? '').length + got.rightPad.length).toBe(inside)
    } else {
      expect(alone).toBeDefined()
      expect(got).toEqual({
        leftPad: ' '.repeat(alone!.left),
        status,
        rightPad: ' '.repeat(alone!.right),
      })
      expect('branch' in got).toBe(false)
    }
  })
})

// ---- non-safe-integer widths: the status alone, whatever the ref ----
test('bossStatusRow case NaN width: the status alone with no padding', () => {
  expect(bossStatusRow(STATUS, NaN, REF)).toEqual({ leftPad: '', status: STATUS, rightPad: '' })
})

test('bossStatusRow case fractional width (25.5), where 25 would show the full ref: no branch', () => {
  const got = bossStatusRow(STATUS, 25.5, REF)
  expect(got.status).toBe(STATUS)
  expect('branch' in got).toBe(false)
})

test('bossStatusRow case fractional width (24.5), where 24 would truncate: no branch', () => {
  const got = bossStatusRow(STATUS, 24.5, REF)
  expect(got.status).toBe(STATUS)
  expect('branch' in got).toBe(false)
})

test('MIN_TRUNCATED_REF_CHARS is the 8-character minimum prefix the cases above rely on', () => {
  expect(MIN_TRUNCATED_REF_CHARS).toBe(8)
})

// ---- fallbackBossBranchSuffix ----
// Parts ['Boss', ' · idle'] take 4 + 7 = 11 cells, and the row keeps 2 cells of
// slack, so avail = columns - 13.
const PARTS = ['Boss', ' · idle']

type SuffixRow = {
  label: string
  columns: number
  parts?: readonly string[]
  ref: string | undefined
  expected: string
}

const SUFFIX_ROWS: SuffixRow[] = [
  // ---- full ref fits ----
  { label: 'full ref, exact fit: avail 16 = suffix 16 (columns 29)', columns: 29, ref: REF, expected: ' · feature/login' },
  { label: 'full ref, one column wider (columns 30)', columns: 30, ref: REF, expected: ' · feature/login' },
  { label: 'full ref, no parts, exact fit (columns 18)', columns: 18, parts: [], ref: REF, expected: ' · feature/login' },
  { label: 'full ref, Latin-1 letters are established cells (columns 40)', columns: 40, ref: 'résumé-fix', expected: ' · résumé-fix' },

  // ---- one column short: a prefix plus an ellipsis ----
  { label: 'truncated, one column short of the exact fit: prefix 11 (columns 28)', columns: 28, ref: REF, expected: ' · feature/log…' },
  { label: 'truncated, prefix 9 (columns 26)', columns: 26, ref: REF, expected: ' · feature/l…' },
  { label: 'truncated, minimum prefix boundary: prefix exactly 8 (columns 25)', columns: 25, ref: REF, expected: ' · feature/…' },
  { label: 'truncated, 10-char ref with no parts at its first short column: prefix 8 (columns 14)', columns: 14, parts: [], ref: 'abcdefghij', expected: ' · abcdefgh…' },

  // ---- too narrow for a prefix of 8: nothing ----
  { label: 'too narrow, one past the minimum prefix: prefix would be 7 (columns 24)', columns: 24, ref: REF, expected: '' },
  { label: 'too narrow, avail 1 (columns 14)', columns: 14, ref: REF, expected: '' },
  { label: 'too narrow, avail 0 (columns 13)', columns: 13, ref: REF, expected: '' },
  { label: 'too narrow, avail -1 (columns 12)', columns: 12, ref: REF, expected: '' },

  // ---- short refs: no ellipsis tier (ref must be longer than 8) ----
  { label: '8-char ref, exact fit: avail 11 (columns 13, no parts)', columns: 13, parts: [], ref: 'abcdefgh', expected: ' · abcdefgh' },
  { label: '8-char ref, one column short: never truncated (columns 12, no parts)', columns: 12, parts: [], ref: 'abcdefgh', expected: '' },
  { label: '9-char ref, exact fit: avail 12 (columns 14, no parts)', columns: 14, parts: [], ref: 'abcdefghi', expected: ' · abcdefghi' },
  { label: '9-char ref, one column short: a prefix of 7 is below the minimum (columns 13, no parts)', columns: 13, parts: [], ref: 'abcdefghi', expected: '' },

  // ---- tiny widths ----
  { label: 'columns 2, no parts: avail 0', columns: 2, parts: [], ref: REF, expected: '' },
  { label: 'columns 1', columns: 1, parts: [], ref: REF, expected: '' },
  { label: 'columns 0', columns: 0, parts: [], ref: REF, expected: '' },
  { label: 'columns negative (-4)', columns: -4, parts: [], ref: REF, expected: '' },

  // ---- no branch ----
  { label: 'no branch (undefined) where a ref would fit (columns 40)', columns: 40, ref: undefined, expected: '' },
  { label: 'no branch (empty string) where a ref would fit (columns 40)', columns: 40, ref: '', expected: '' },

  // ---- non-safe-integer widths ----
  { label: 'columns NaN', columns: NaN, ref: REF, expected: '' },
  { label: 'columns fractional (29.5), where 29 would show the full ref', columns: 29.5, ref: REF, expected: '' },
  { label: 'columns Infinity', columns: Infinity, ref: REF, expected: '' },
  { label: 'columns 2 ** 53 (not a safe integer)', columns: 2 ** 53, ref: REF, expected: '' },

  // ---- non-ASCII parts ----
  { label: 'non-ASCII branch (CJK) where the full ref would fit (columns 40)', columns: 40, ref: 'feat/日本語', expected: '' },
  { label: 'non-ASCII branch (arrow) where the full ref would fit (columns 40)', columns: 40, ref: 'a→b', expected: '' },
  { label: 'non-ASCII part (check mark) among the parts where the full ref would fit (columns 40)', columns: 40, parts: ['Boss', ' · ✓'], ref: REF, expected: '' },
  { label: 'non-ASCII part (ellipsis) first among the parts (columns 40)', columns: 40, parts: ['Boss…', ' · idle'], ref: REF, expected: '' },
]

SUFFIX_ROWS.forEach(({ label, columns, parts = PARTS, ref, expected }, at) => {
  test(`fallbackBossBranchSuffix case ${at + 1}: ${label}`, () => {
    expect(fallbackBossBranchSuffix(columns, parts, ref)).toBe(expected)
  })
})
