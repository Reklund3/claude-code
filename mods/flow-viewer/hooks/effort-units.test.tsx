// Unit tests for the pure effort helpers of the flow-viewer (plan section 3.4).
// Written before the implementation exists: hooks/effort.ts does not exist yet, so
// this file fails to load on the static './effort' import until it does (that is the
// expected red). It will export:
//   parseEffort(raw: unknown): EffortValue | undefined
//   effortWord(v: EffortValue): string
//   effortLabels(view: { set?: EffortValue; ran?: EffortValue }): { text: string; dim: boolean }[]
//   bottomBorder(inside: number, labels: { text: string; dim: boolean }[]): string
//   fallbackSegment(view: { set?: EffortValue; ran?: EffortValue }, room: number): string
// An EffortValue is 'low' | 'medium' | 'high' | 'xhigh' | 'max' or a safe integer >= 1.
//
// Covered:
//   parseEffort    - the five levels, case-sensitivity, whitespace, safe integers and
//                    digit-only strings of one, boundaries 1/0 and MAX_SAFE_INTEGER/+1,
//                    and every other input class (non-integers, non-numbers, non-strings).
//   effortWord     - a level returns itself, a number returns String(n).
//   effortLabels   - tiers longest first; `ran` wins over `set`; `set` alone is dim and
//                    never a bare value; neither gives [].
//   bottomBorder   - tier choice (first with text.length <= inside - 4), exact strings at
//                    the fit / no-fit boundary, empty labels, and that the total width is
//                    always inside + 2.
//   fallbackSegment - ' · effort R' / ' · effort set C', only when it fits in `room`.
//
// All functions are pure, so the file needs no harness. A dynamic import() is not an
// alternative to the static import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { parseEffort, effortWord, effortLabels, bottomBorder, fallbackSegment } from './effort'

type Label = { text: string; dim: boolean }
const lab = (text: string, dim = false): Label => ({ text, dim })

// ---------------------------------------------------------------------------
// parseEffort
// ---------------------------------------------------------------------------

const ACCEPTED: { raw: unknown; shown: string; value: unknown }[] = [
  { raw: 'low', shown: "'low'", value: 'low' },
  { raw: 'medium', shown: "'medium'", value: 'medium' },
  { raw: 'high', shown: "'high'", value: 'high' },
  { raw: 'xhigh', shown: "'xhigh'", value: 'xhigh' },
  { raw: 'max', shown: "'max'", value: 'max' },
  { raw: 1, shown: '1 (smallest accepted integer)', value: 1 },
  { raw: 2048, shown: '2048', value: 2048 },
  { raw: Number.MAX_SAFE_INTEGER, shown: 'Number.MAX_SAFE_INTEGER', value: Number.MAX_SAFE_INTEGER },
  { raw: '1', shown: "'1'", value: 1 },
  { raw: '2048', shown: "'2048'", value: 2048 },
  { raw: String(Number.MAX_SAFE_INTEGER), shown: 'String(Number.MAX_SAFE_INTEGER)', value: Number.MAX_SAFE_INTEGER },
]

ACCEPTED.forEach((row) => {
  test(`parseEffort accepts ${row.shown} -> ${JSON.stringify(row.value)}`, () => {
    expect(parseEffort(row.raw)).toBe(row.value)
  })
})

const REJECTED: { raw: unknown; shown: string }[] = [
  // wrong case, unknown words, whitespace
  { raw: 'High', shown: "'High' (case-sensitive)" },
  { raw: 'LOW', shown: "'LOW' (case-sensitive)" },
  { raw: 'XHigh', shown: "'XHigh' (case-sensitive)" },
  { raw: 'turbo', shown: "'turbo' (unknown word)" },
  { raw: '', shown: "'' (empty string)" },
  { raw: ' low', shown: "' low' (leading space)" },
  { raw: 'low ', shown: "'low ' (trailing space)" },
  { raw: ' 5', shown: "' 5' (leading space before digits)" },
  { raw: '5 ', shown: "'5 ' (trailing space after digits)" },
  // numbers below the boundary or not safe integers
  { raw: 0, shown: '0 (boundary below 1)' },
  { raw: -0, shown: '-0' },
  { raw: -5, shown: '-5' },
  { raw: 1.5, shown: '1.5' },
  { raw: NaN, shown: 'NaN' },
  { raw: Infinity, shown: 'Infinity' },
  { raw: -Infinity, shown: '-Infinity' },
  { raw: Number.MAX_SAFE_INTEGER + 1, shown: 'Number.MAX_SAFE_INTEGER + 1 (boundary above)' },
  // strings that are not digit-only
  { raw: '0', shown: "'0' (boundary below 1)" },
  { raw: '00', shown: "'00'" },
  { raw: '007', shown: "'007' (leading zeros)" },
  { raw: '-5', shown: "'-5'" },
  { raw: '+5', shown: "'+5'" },
  { raw: '1.5', shown: "'1.5'" },
  { raw: '12a', shown: "'12a'" },
  { raw: '1e3', shown: "'1e3'" },
  { raw: '0x10', shown: "'0x10'" },
  { raw: String(Number.MAX_SAFE_INTEGER + 1), shown: 'String(Number.MAX_SAFE_INTEGER + 1)' },
  { raw: '99999999999999999999', shown: "'99999999999999999999' (far above safe)" },
  // other types
  { raw: null, shown: 'null' },
  { raw: undefined, shown: 'undefined' },
  { raw: true, shown: 'true' },
  { raw: false, shown: 'false' },
  { raw: {}, shown: '{}' },
  { raw: { level: 'high' }, shown: "{ level: 'high' }" },
  { raw: [], shown: '[]' },
  { raw: ['high'], shown: "['high']" },
  { raw: () => 'high', shown: 'a function' },
]

REJECTED.forEach((row) => {
  test(`parseEffort rejects ${row.shown} -> undefined`, () => {
    expect(parseEffort(row.raw)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// effortWord
// ---------------------------------------------------------------------------

const WORDS: { value: any; word: string }[] = [
  { value: 'low', word: 'low' },
  { value: 'medium', word: 'medium' },
  { value: 'high', word: 'high' },
  { value: 'xhigh', word: 'xhigh' },
  { value: 'max', word: 'max' },
  { value: 1, word: '1' },
  { value: 2048, word: '2048' },
  { value: Number.MAX_SAFE_INTEGER, word: String(Number.MAX_SAFE_INTEGER) },
]

WORDS.forEach((row) => {
  test(`effortWord(${JSON.stringify(row.value)}) -> '${row.word}'`, () => {
    expect(effortWord(row.value)).toBe(row.word)
  })
})

// ---------------------------------------------------------------------------
// effortLabels
// ---------------------------------------------------------------------------

test('effortLabels with ran defined -> [effort R, R], neither dim (level)', () => {
  expect(effortLabels({ ran: 'high' })).toEqual([lab('effort high'), lab('high')])
})

test('effortLabels with ran defined -> [effort R, R], neither dim (number)', () => {
  expect(effortLabels({ ran: 2048 })).toEqual([lab('effort 2048'), lab('2048')])
})

test('effortLabels with ran and set both defined -> set is ignored', () => {
  expect(effortLabels({ ran: 'max', set: 'low' })).toEqual([lab('effort max'), lab('max')])
})

test('effortLabels with ran and an equal set -> still not dim', () => {
  expect(effortLabels({ ran: 'high', set: 'high' })).toEqual([lab('effort high'), lab('high')])
})

test('effortLabels with only set defined -> [effort set C, set C], both dim (level)', () => {
  expect(effortLabels({ set: 'xhigh' })).toEqual([lab('effort set xhigh', true), lab('set xhigh', true)])
})

test('effortLabels with only set defined -> [effort set C, set C], both dim (number)', () => {
  expect(effortLabels({ set: 4096 })).toEqual([lab('effort set 4096', true), lab('set 4096', true)])
})

test('effortLabels with only set defined -> no tier is the bare value', () => {
  const texts = effortLabels({ set: 'medium' }).map((l) => l.text)
  expect(texts).not.toContain('medium')
  expect(texts.every((t) => t.includes('set'))).toBe(true)
})

test('effortLabels with neither defined -> []', () => {
  expect(effortLabels({})).toEqual([])
})

test('effortLabels with both explicitly undefined -> []', () => {
  expect(effortLabels({ set: undefined, ran: undefined })).toEqual([])
})

test('effortLabels orders tiers longest first', () => {
  for (const view of [{ ran: 'low' }, { set: 'low' }, { ran: 77 }, { set: 77 }] as any[]) {
    const lens = effortLabels(view).map((l) => l.text.length)
    expect(lens.length).toBe(2)
    expect(lens[0]).toBeGreaterThan(lens[1]!)
  }
})

// ---------------------------------------------------------------------------
// bottomBorder
// ---------------------------------------------------------------------------

const BOTH_TIERS: Label[] = [lab('effort high'), lab('high')] // lengths 11, 4

test('bottomBorder(15, [effort high, high]) -> longest tier fits exactly (len == inside - 4)', () => {
  // 11 <= 15 - 4; dashes = 15 - 11 - 3 = 1
  const out = bottomBorder(15, BOTH_TIERS)
  expect(out).toBe('╰' + '─'.repeat(1) + ' effort high ─╯')
  expect(out).toBe('╰─ effort high ─╯')
  expect(out.length).toBe(17)
})

test('bottomBorder(14, [effort high, high]) -> longest tier does not fit (len == inside - 3), second tier chosen', () => {
  // 11 > 14 - 4 = 10; 4 <= 10; dashes = 14 - 4 - 3 = 7
  const out = bottomBorder(14, BOTH_TIERS)
  expect(out).toBe('╰' + '─'.repeat(7) + ' high ─╯')
  expect(out).toBe('╰─────── high ─╯')
  expect(out.length).toBe(16)
})

test('bottomBorder(8, [effort high, high]) -> second tier fits exactly (len == inside - 4)', () => {
  // 4 <= 8 - 4; dashes = 8 - 4 - 3 = 1
  const out = bottomBorder(8, BOTH_TIERS)
  expect(out).toBe('╰─ high ─╯')
  expect(out.length).toBe(10)
})

test('bottomBorder(7, [effort high, high]) -> no tier fits (len == inside - 3), plain border', () => {
  const out = bottomBorder(7, BOTH_TIERS)
  expect(out).toBe('╰' + '─'.repeat(7) + '╯')
  expect(out).toBe('╰───────╯')
  expect(out.length).toBe(9)
})

test('bottomBorder(30, [effort high, high]) -> wide card uses the longest tier', () => {
  const out = bottomBorder(30, BOTH_TIERS)
  expect(out).toBe('╰' + '─'.repeat(30 - 11 - 3) + ' effort high ─╯')
  expect(out.length).toBe(32)
})

test('bottomBorder keeps the dim label text unchanged (dim is the caller\'s concern)', () => {
  const out = bottomBorder(20, [lab('effort set max', true), lab('set max', true)])
  // 14 <= 16; dashes = 20 - 14 - 3 = 3
  expect(out).toBe('╰' + '─'.repeat(3) + ' effort set max ─╯')
  expect(out.length).toBe(22)
})

test('bottomBorder with a single-tier list that fits', () => {
  // 'max' len 3 <= 10 - 4
  const out = bottomBorder(10, [lab('max')])
  expect(out).toBe('╰' + '─'.repeat(10 - 3 - 3) + ' max ─╯')
  expect(out.length).toBe(12)
})

test('bottomBorder with a single-tier list that does not fit -> plain border', () => {
  // 'effort high' len 11 > 12 - 4 = 8
  const out = bottomBorder(12, [lab('effort high')])
  expect(out).toBe('╰' + '─'.repeat(12) + '╯')
})

test('bottomBorder picks the first fitting tier, not the best-fitting one', () => {
  // Both fit at inside 20; the first listed wins.
  const out = bottomBorder(20, [lab('effort set high', true), lab('set high', true), lab('x')])
  expect(out).toBe('╰' + '─'.repeat(20 - 15 - 3) + ' effort set high ─╯')
})

test('bottomBorder skips a non-fitting first tier and a non-fitting second tier to a third', () => {
  // inside 9: limit 5. 11 no, 8 no, 4 yes.
  const out = bottomBorder(9, [lab('effort high'), lab('set high'), lab('high')])
  expect(out).toBe('╰' + '─'.repeat(9 - 4 - 3) + ' high ─╯')
  expect(out).toBe('╰── high ─╯')
})

test('bottomBorder with an empty labels list -> plain border', () => {
  expect(bottomBorder(10, [])).toBe('╰' + '─'.repeat(10) + '╯')
  expect(bottomBorder(10, [])).toBe('╰──────────╯')
})

test('bottomBorder with an empty labels list and inside 0 -> corners only', () => {
  expect(bottomBorder(0, [])).toBe('╰╯')
})

test('bottomBorder with a label and inside 0 -> corners only', () => {
  expect(bottomBorder(0, BOTH_TIERS)).toBe('╰╯')
})

test('bottomBorder total width is always inside + 2, for every inside from 0 to 60', () => {
  const sets: Label[][] = [
    [],
    BOTH_TIERS,
    [lab('effort set medium', true), lab('set medium', true)],
    [lab('effort 9007199254740991'), lab('9007199254740991')],
    [lab('max')],
  ]
  for (const labels of sets) {
    for (let inside = 0; inside <= 60; inside++) {
      const out = bottomBorder(inside, labels)
      expect(out.length).toBe(inside + 2)
      expect(out.startsWith('╰')).toBe(true)
      expect(out.endsWith('╯')).toBe(true)
    }
  }
})

test('bottomBorder includes a label exactly when some tier has text.length <= inside - 4', () => {
  for (let inside = 0; inside <= 40; inside++) {
    const out = bottomBorder(inside, BOTH_TIERS)
    const expectedLabel = [11, 4].some((n) => n <= inside - 4)
    expect(out.includes('high')).toBe(expectedLabel)
    expect(out.includes('effort')).toBe(11 <= inside - 4)
  }
})

// ---------------------------------------------------------------------------
// fallbackSegment
// ---------------------------------------------------------------------------

test("fallbackSegment with ran known and enough room -> ' · effort R'", () => {
  expect(fallbackSegment({ ran: 'high' }, 40)).toBe(' · effort high')
})

test("fallbackSegment with only set known and enough room -> ' · effort set C'", () => {
  expect(fallbackSegment({ set: 'max' }, 40)).toBe(' · effort set max')
})

test('fallbackSegment lets ran win over set', () => {
  expect(fallbackSegment({ ran: 'low', set: 'max' }, 40)).toBe(' · effort low')
})

test('fallbackSegment with a number value', () => {
  expect(fallbackSegment({ ran: 2048 }, 40)).toBe(' · effort 2048')
  expect(fallbackSegment({ set: 2048 }, 40)).toBe(' · effort set 2048')
})

test("fallbackSegment room == length (' · effort high' is 14) -> returned", () => {
  const seg = ' · effort high'
  expect(seg.length).toBe(14)
  expect(fallbackSegment({ ran: 'high' }, seg.length)).toBe(seg)
})

test('fallbackSegment room == length - 1 -> empty string', () => {
  expect(fallbackSegment({ ran: 'high' }, ' · effort high'.length - 1)).toBe('')
})

test("fallbackSegment set-only room == length (' · effort set high' is 18) -> returned", () => {
  const seg = ' · effort set high'
  expect(seg.length).toBe(18)
  expect(fallbackSegment({ set: 'high' }, seg.length)).toBe(seg)
})

test('fallbackSegment set-only room == length - 1 -> empty string', () => {
  expect(fallbackSegment({ set: 'high' }, ' · effort set high'.length - 1)).toBe('')
})

test('fallbackSegment room 0 -> empty string', () => {
  expect(fallbackSegment({ ran: 'high' }, 0)).toBe('')
  expect(fallbackSegment({ set: 'high' }, 0)).toBe('')
})

test('fallbackSegment with neither known -> empty string, whatever the room', () => {
  expect(fallbackSegment({}, 0)).toBe('')
  expect(fallbackSegment({}, 100)).toBe('')
})
