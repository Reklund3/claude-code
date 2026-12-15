// Unit tests for isCellText and isEstablishedCellText (hooks/render-text.ts;
// neither export exists yet, so this file fails at the './render-text' import
// until the implementation lands).
//   isCellText(text: string): boolean
//   isEstablishedCellText(text: string): boolean
// Contract: the allowed set, after normalizeRenderText has folded the six smart
// marks to ASCII, is printable ASCII U+0020-U+007E, Latin-1 letters U+00C0-U+00D6,
// U+00D8-U+00F6 and U+00F8-U+00FF (not the multiplication sign U+00D7 and not the
// division sign U+00F7), Latin Extended-A U+0100-U+017F, Latin Extended-B
// U+0180-U+024F and Latin Extended Additional U+1E00-U+1EFF. Everything else is
// excluded, including U+00A0-U+00BF and the combining marks U+0300-U+036F.
// Precomposed forms only. isCellText does not fold: the six raw marks and the
// ellipsis return false.
//
// The functions are pure, so the file needs no harness. All non-ASCII characters
// are written as \u escapes so the source is unambiguous. The static import is
// intentional: a dynamic import() is refused by the runner.
import { expect, test } from 'claude-code/testing'
import { isCellText, isEstablishedCellText } from '../hooks/render-text'

// ---------------------------------------------------------------------------
// isCellText: true
// ---------------------------------------------------------------------------

const CELL_TRUE_ROWS: { label: string; input: string }[] = [
  { label: 'empty string', input: '' },
  { label: 'Resume with precomposed acute (Latin-1 letters)', input: 'Résumé' },
  { label: 'Strasse with sharp s U+00DF', input: 'Straße' },
  { label: 'Soren with o-stroke U+00F8', input: 'Søren' },
  { label: 'mael with ae ligature U+00E6', input: 'mæl' },
  { label: 'Lodz with Latin Extended-A letters', input: 'Łódź' },
  { label: 'U+01C4 Latin Extended-B digraph', input: 'Ǆ' },
  { label: 'U+024F top of Latin Extended-B', input: 'ɏ' },
  {
    label: 'Tieng Viet with Latin Extended Additional letters',
    input: 'Tiếng Việt',
  },
  { label: 'U+1E00 bottom of Latin Extended Additional', input: 'Ḁ' },
  { label: 'U+1EFF top of Latin Extended Additional', input: 'ỿ' },
]

CELL_TRUE_ROWS.forEach((row) => {
  test(`isCellText true: ${row.label}`, () => {
    expect(isCellText(row.input)).toBe(true)
  })
})

// One row per printable ASCII code point, U+0020 through U+007E.
for (let code = 0x20; code <= 0x7e; code++) {
  const hex = code.toString(16).toUpperCase().padStart(4, '0')
  test(`isCellText true: printable ASCII U+${hex} ${JSON.stringify(String.fromCharCode(code))}`, () => {
    expect(isCellText(String.fromCharCode(code))).toBe(true)
  })
}

// ---------------------------------------------------------------------------
// isCellText: false
// ---------------------------------------------------------------------------

const CELL_FALSE_ROWS: { label: string; input: string }[] = [
  { label: 'U+00D7 multiplication sign (excluded hole in Latin-1)', input: '×' },
  { label: 'U+00F7 division sign (excluded hole in Latin-1)', input: '÷' },
  { label: 'U+00A0 no-break space (bottom of excluded U+00A0-U+00BF)', input: ' ' },
  { label: 'U+00AD soft hyphen (inside excluded U+00A0-U+00BF)', input: '­' },
  { label: 'U+00B7 middle dot (inside excluded U+00A0-U+00BF)', input: '·' },
  { label: 'U+00BF inverted question mark (top of excluded U+00A0-U+00BF)', input: '¿' },
  { label: 'decomposed e plus U+0301 combining acute', input: 'é' },
  { label: 'emoji U+1F600 (surrogate pair)', input: '\u{1F600}' },
  { label: 'CJK U+65E5 U+672C', input: '日本' },
  { label: 'Greek U+03A9 omega', input: 'Ω' },
  { label: 'U+0250 first code point past Latin Extended-B', input: 'ɐ' },
  { label: 'raw U+2018 left single quote (isCellText does not fold)', input: '‘' },
  { label: 'raw U+2019 right single quote (isCellText does not fold)', input: '’' },
  { label: 'raw U+201C left double quote (isCellText does not fold)', input: '“' },
  { label: 'raw U+201D right double quote (isCellText does not fold)', input: '”' },
  { label: 'raw U+2013 en dash (isCellText does not fold)', input: '–' },
  { label: 'raw U+2014 em dash (isCellText does not fold)', input: '—' },
  { label: 'U+2026 horizontal ellipsis', input: '…' },
]

CELL_FALSE_ROWS.forEach((row) => {
  test(`isCellText false: ${row.label}`, () => {
    expect(isCellText(row.input)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// isEstablishedCellText
// ---------------------------------------------------------------------------

const ESTABLISHED_TRUE_ROWS: { label: string; input: string }[] = [
  { label: 'a middle-dot b', input: 'a · b' },
  { label: 'Resume middle-dot coder', input: 'Résumé · coder' },
]

ESTABLISHED_TRUE_ROWS.forEach((row) => {
  test(`isEstablishedCellText true: ${row.label}`, () => {
    expect(isEstablishedCellText(row.input)).toBe(true)
  })
})

const ESTABLISHED_FALSE_ROWS: { label: string; input: string }[] = [
  { label: 'U+00D7 multiplication sign', input: '×' },
  { label: 'CJK U+65E5 U+672C', input: '日本' },
  { label: 'emoji U+1F600', input: '\u{1F600}' },
]

ESTABLISHED_FALSE_ROWS.forEach((row) => {
  test(`isEstablishedCellText false: ${row.label}`, () => {
    expect(isEstablishedCellText(row.input)).toBe(false)
  })
})
