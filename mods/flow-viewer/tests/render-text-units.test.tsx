// Unit tests for normalizeRenderText (hooks/render-text.ts, not yet created).
//   normalizeRenderText(text: string): string
// Contract: U+2018 and U+2019 become ', U+201C and U+201D become ", U+2013 and
// U+2014 become -. Every other character is returned unchanged, and a string
// without any of the six marks is returned as an equal value. Each mark maps to
// exactly one UTF-16 code unit, so the length never changes.
//
// The function is pure, so the file needs no harness. All non-ASCII characters
// are written as \u escapes so the source is unambiguous. The static import is
// intentional: a dynamic import() is refused by the runner.
import { expect, test } from 'claude-code/testing'
import { normalizeRenderText } from '../hooks/render-text'

// ---------------------------------------------------------------------------
// Each of the six marks maps to its ASCII replacement
// ---------------------------------------------------------------------------

const MARK_ROWS: { label: string; input: string; expected: string }[] = [
  { label: 'U+2018 left single quote', input: '‘', expected: "'" },
  { label: 'U+2019 right single quote', input: '’', expected: "'" },
  { label: 'U+201C left double quote', input: '“', expected: '"' },
  { label: 'U+201D right double quote', input: '”', expected: '"' },
  { label: 'U+2013 en dash', input: '–', expected: '-' },
  { label: 'U+2014 em dash', input: '—', expected: '-' },
]

MARK_ROWS.forEach((row) => {
  test(`normalizeRenderText maps ${row.label} to ${JSON.stringify(row.expected)}`, () => {
    expect(normalizeRenderText(row.input)).toBe(row.expected)
  })
})

// ---------------------------------------------------------------------------
// Mixed input
// ---------------------------------------------------------------------------

test('normalizeRenderText mixed input: all six marks among ASCII text', () => {
  const input = 'it’s ‘a’ “b” 1–2—3'
  expect(normalizeRenderText(input)).toBe('it\'s \'a\' "b" 1-2-3')
})

// ---------------------------------------------------------------------------
// Printable ASCII, including the empty string, comes back unchanged
// ---------------------------------------------------------------------------

const ALL_PRINTABLE_ASCII = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) =>
  String.fromCharCode(0x20 + i),
).join('')

const ASCII_ROWS: { label: string; input: string }[] = [
  { label: 'empty string', input: '' },
  { label: 'single space (0x20, lowest printable)', input: ' ' },
  { label: 'tilde (0x7E, highest printable)', input: '~' },
  { label: 'plain word', input: 'hello' },
  { label: 'ASCII apostrophe and double quote', input: `it's "quoted"` },
  { label: 'ASCII hyphen-minus', input: 'a-b - c' },
  { label: 'all of 0x20-0x7E in order', input: ALL_PRINTABLE_ASCII },
]

ASCII_ROWS.forEach((row) => {
  test(`normalizeRenderText leaves ASCII unchanged: ${row.label}`, () => {
    expect(normalizeRenderText(row.input)).toBe(row.input)
  })
})

// ---------------------------------------------------------------------------
// Characters outside the set come back unchanged
// ---------------------------------------------------------------------------

const OUTSIDE_ROWS: { label: string; input: string }[] = [
  { label: 'U+00E9 e acute', input: 'é' },
  { label: 'emoji U+1F600 (surrogate pair)', input: '\u{1F600}' },
  { label: 'U+2026 horizontal ellipsis', input: '…' },
  { label: 'U+201A single low-9 quote', input: '‚' },
  { label: 'U+201E double low-9 quote', input: '„' },
  { label: 'U+2032 prime', input: '′' },
  { label: 'U+2212 minus sign', input: '−' },
]

OUTSIDE_ROWS.forEach((row) => {
  test(`normalizeRenderText leaves ${row.label} unchanged`, () => {
    expect(normalizeRenderText(row.input)).toBe(row.input)
  })
})

// ---------------------------------------------------------------------------
// Length is preserved: each mark maps to one code unit
// ---------------------------------------------------------------------------

MARK_ROWS.forEach((row) => {
  test(`normalizeRenderText keeps length for ${row.label}`, () => {
    expect(normalizeRenderText(row.input).length).toBe(row.input.length)
  })
})

test('normalizeRenderText keeps length for a string of all six marks', () => {
  const input = '‘’“”–—'
  expect(normalizeRenderText(input).length).toBe(6)
})
