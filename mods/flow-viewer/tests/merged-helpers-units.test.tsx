// Characterization tests for three helpers the merge work keeps intact:
//   B-244  sanitizeText (hooks/pipeline.ts)
//   B-245  mapListedStatus (hooks/pipeline.ts)
//   B-246  fit (hooks/card-layout.ts today; the import path is unchanged after the move)
//
// mapListedStatus is a named static import of a symbol the design exports from
// pipeline.ts. Until it is exported the file fails at link time naming it
// (RED-BY-COMPILE). After that every row characterizes behavior that already exists.
//
// Invisible and control characters are written as \u escapes so the table reads the
// same in any editor. Each row is its own test, named `B-nnn row N: ...`; B-245 rows
// are numbered 1-9 in table order.
import { expect, test } from 'claude-code/testing'
import { fit } from '../hooks/card-layout'
import { mapListedStatus, sanitizeText } from '../hooks/pipeline'

// B-244 Scenario Outline: sanitizeText
const SANITIZE_ROWS: { row: number; label: string; input: string; output: string }[] = [
  { row: 1, label: 'surrounding and repeated spaces collapse and trim', input: '  a  b  ', output: 'a b' },
  { row: 2, label: 'bidi override U+202E is removed', input: 'a‮b', output: 'ab' },
  { row: 3, label: 'zero-width space U+200B and BOM U+FEFF are removed', input: 'a​b﻿', output: 'ab' },
  { row: 4, label: 'BEL U+0007 and NEL U+0085 collapse to one space', input: 'a\u0007\u0085b', output: 'a b' },
  { row: 5, label: 'newline and tab collapse to one space', input: 'a\n\tb', output: 'a b' },
  { row: 6, label: 'only isolates U+2066 U+2069 gives the empty string', input: '⁦⁩', output: '' },
]

for (const { row, label, input, output } of SANITIZE_ROWS) {
  test(`B-244 row ${row}: ${label}`, () => {
    expect(sanitizeText(input)).toBe(output)
  })
}

// B-245 Scenario Outline: mapListedStatus
const STATUS_ROWS: { row: number; input: string; output: string }[] = [
  { row: 1, input: 'pending', output: 'running' },
  { row: 2, input: 'running', output: 'running' },
  { row: 3, input: 'waiting', output: 'waiting' },
  { row: 4, input: 'idle', output: 'idle' },
  { row: 5, input: 'completed', output: 'completed' },
  { row: 6, input: 'failed', output: 'failed' },
  { row: 7, input: 'killed', output: 'stopped' },
  { row: 8, input: '', output: 'running' },
  { row: 9, input: 'paused', output: 'running' },
]

for (const { row, input, output } of STATUS_ROWS) {
  test(`B-245 row ${row}: mapListedStatus(${JSON.stringify(input)}) is ${output}`, () => {
    expect(mapListedStatus(input)).toBe(output)
  })
}

// B-246 Scenario Outline: fit
const FIT_ROWS: { row: number; label: string; text: string; columns: number; output: string }[] = [
  { row: 1, label: 'shorter than the width is padded', text: 'abc', columns: 5, output: 'abc  ' },
  { row: 2, label: 'exactly the width is unchanged', text: 'abcde', columns: 5, output: 'abcde' },
  { row: 3, label: 'one past the width is cut with an ellipsis', text: 'abcdef', columns: 5, output: 'abcd…' },
  { row: 4, label: 'width 1 keeps only the ellipsis', text: 'ab', columns: 1, output: '…' },
  { row: 5, label: 'width 0 gives the empty string', text: 'x', columns: 0, output: '' },
  { row: 6, label: 'negative width gives the empty string', text: 'x', columns: -1, output: '' },
  { row: 7, label: 'empty text is padded to the width', text: '', columns: 3, output: '   ' },
]

for (const { row, label, text, columns, output } of FIT_ROWS) {
  test(`B-246 row ${row}: ${label}`, () => {
    expect(fit(text, columns)).toBe(output)
  })
}
