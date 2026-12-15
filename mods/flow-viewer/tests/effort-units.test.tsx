// Unit tests for the pure effort helpers of the flow-viewer (plan section 3.4).
// hooks/effort.ts exists and exports the helpers below; this file imports it
// statically from '../hooks/effort':
//   parseEffort(raw: unknown): EffortValue | undefined
//   effortWord(v: EffortValue): string
//   effortLabels(view: { set?: EffortValue; ran?: EffortValue }): { text: string; dim: boolean }[]
//   fallbackSegment(view: { set?: EffortValue; ran?: EffortValue }, room: number): string
// An EffortValue is 'low' | 'medium' | 'high' | 'xhigh' | 'max' or a safe integer >= 1.
//
// Covered:
//   parseEffort    - the five levels, case-sensitivity, whitespace, safe integers and
//                    digit-only strings of one, boundaries 1/0 and MAX_SAFE_INTEGER/+1,
//                    and every other input class (non-integers, non-numbers, non-strings).
//   effortWord     - a level returns itself, a number returns String(n).
//   effortLabels   - exactly one label: `R` (not dim) for a level that ran, `set C` (dim) for a
//                    configured-only level; `ran` wins over `set`; neither gives []; the word
//                    'effort' never appears.
//   fallbackSegment - ' · R' / ' · set C', only when it fits in `room`.
//
// All functions are pure, so the file needs no harness. A dynamic import() is not an
// alternative to the static import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { parseEffort, effortWord, effortLabels, fallbackSegment } from '../hooks/effort'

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

test('effortLabels with ran defined -> [R], not dim (level)', () => {
  expect(effortLabels({ ran: 'high' })).toEqual([lab('high')])
})

test('effortLabels with ran defined -> [R], not dim (number)', () => {
  expect(effortLabels({ ran: 2048 })).toEqual([lab('2048')])
})

test('effortLabels with ran and set both defined -> set is ignored', () => {
  expect(effortLabels({ ran: 'max', set: 'low' })).toEqual([lab('max')])
})

test('effortLabels with ran and an equal set -> still not dim', () => {
  expect(effortLabels({ ran: 'high', set: 'high' })).toEqual([lab('high')])
})

test('effortLabels with only set defined -> [set C], dim (level)', () => {
  expect(effortLabels({ set: 'xhigh' })).toEqual([lab('set xhigh', true)])
})

test('effortLabels with only set defined -> [set C], dim (number)', () => {
  expect(effortLabels({ set: 4096 })).toEqual([lab('set 4096', true)])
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

test('effortLabels gives exactly one label', () => {
  for (const view of [{ ran: 'low' }, { set: 'low' }, { ran: 77 }, { set: 77 }] as any[]) {
    expect(effortLabels(view).length).toBe(1)
  }
})

// ---------------------------------------------------------------------------
// fallbackSegment
// ---------------------------------------------------------------------------

test("fallbackSegment with ran known and enough room -> ' · R'", () => {
  expect(fallbackSegment({ ran: 'high' }, 40)).toBe(' · high')
})

test("fallbackSegment with only set known and enough room -> ' · set C'", () => {
  expect(fallbackSegment({ set: 'max' }, 40)).toBe(' · set max')
})

test('fallbackSegment lets ran win over set', () => {
  expect(fallbackSegment({ ran: 'low', set: 'max' }, 40)).toBe(' · low')
})

test('fallbackSegment with a number value', () => {
  expect(fallbackSegment({ ran: 2048 }, 40)).toBe(' · 2048')
  expect(fallbackSegment({ set: 2048 }, 40)).toBe(' · set 2048')
})

test("fallbackSegment room == length (' · high' is 7) -> returned", () => {
  const seg = ' · high'
  expect(seg.length).toBe(7)
  expect(fallbackSegment({ ran: 'high' }, seg.length)).toBe(seg)
})

test('fallbackSegment room == length - 1 -> empty string', () => {
  expect(fallbackSegment({ ran: 'high' }, ' · high'.length - 1)).toBe('')
})

test("fallbackSegment set-only room == length (' · set high' is 11) -> returned", () => {
  const seg = ' · set high'
  expect(seg.length).toBe(11)
  expect(fallbackSegment({ set: 'high' }, seg.length)).toBe(seg)
})

test('fallbackSegment set-only room == length - 1 -> empty string', () => {
  expect(fallbackSegment({ set: 'high' }, ' · set high'.length - 1)).toBe('')
})

test('fallbackSegment room 0 -> empty string', () => {
  expect(fallbackSegment({ ran: 'high' }, 0)).toBe('')
  expect(fallbackSegment({ set: 'high' }, 0)).toBe('')
})

test('fallbackSegment with neither known -> empty string, whatever the room', () => {
  expect(fallbackSegment({}, 0)).toBe('')
  expect(fallbackSegment({}, 100)).toBe('')
})
