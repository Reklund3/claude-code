// Input-space tests for escape-sequence sanitizing of report-derived text in
// pipeline.ts (B-281..B-284). Contract: sanitizeText strips ANSI CSI and OSC escape
// sequences before it strips control and BiDi characters, and parseFirstLineStatus,
// parseSpecialistSliceLine and parseUnfencedBlockedLines apply sanitizeText, so raw
// escape codes in STATUS:, SLICE: and BLOCKED: lines never reach <Text>.
//
// Written before the behavior exists. Rows that feed an escape or BiDi character fail
// today because the code survives in the returned text (EXPECTED-RED); the plain-text
// rows pass today (GREEN-PREEXISTING) and must stay green.
//
// Each table row is its own test, titled `B-nnn row N: <label>`, so a failing row names
// itself in the runner's output.
import { expect, test } from 'claude-code/testing'
import { parseFirstLineStatus, parseSpecialistSliceLine, parseUnfencedBlockedLines, sanitizeText } from '../hooks/pipeline'

const ESC = '\u001b'
const BEL = '\u0007'
const CSI_RED = `${ESC}[31m`
const CSI_RESET = `${ESC}[0m`
const OSC_BEL = `${ESC}]0;title${BEL}`
const OSC_ST = `${ESC}]0;title${ESC}\\`
const RLO = '‮' // right-to-left override

// B-281: parseFirstLineStatus (STATUS: / TEST-STATUS: first line)
type StatusRow = { label: string; type: string; text: string; expected: string }
const STATUS_ROWS: StatusRow[] = [
  { label: 'plain architect line unchanged (regression)', type: 'architect', text: 'STATUS: DESIGN', expected: 'STATUS: DESIGN' },
  { label: 'plain test-lead line unchanged (regression)', type: 'test-lead', text: 'TEST-STATUS: READY', expected: 'TEST-STATUS: READY' },
  { label: 'CSI color around the value is removed', type: 'architect', text: `STATUS: ${CSI_RED}DESIGN${CSI_RESET}`, expected: 'STATUS: DESIGN' },
  { label: 'OSC with BEL terminator is removed', type: 'architect', text: `STATUS: ${OSC_BEL}DESIGN`, expected: 'STATUS: DESIGN' },
  { label: 'OSC with ST terminator is removed', type: 'architect', text: `STATUS: ${OSC_ST}DESIGN`, expected: 'STATUS: DESIGN' },
  { label: 'CSI in a test-lead TEST-STATUS line is removed', type: 'test-lead', text: `TEST-STATUS: ${CSI_RED}GAPS${CSI_RESET}`, expected: 'TEST-STATUS: GAPS' },
  { label: 'BiDi override is stripped', type: 'architect', text: `STATUS: DE${RLO}SIGN`, expected: 'STATUS: DESIGN' },
]
STATUS_ROWS.forEach((row, i) => {
  test(`B-281 row ${i + 1}: ${row.label}`, () => {
    const result = parseFirstLineStatus(row.type, `${row.text}\nbody`)
    expect(result).toBe(row.expected)
    expect(result).not.toContain(ESC)
  })
})

// B-282: parseSpecialistSliceLine (SLICE: first line, returns the slice id)
type SliceRow = { label: string; text: string; expected: string }
const SLICE_ROWS: SliceRow[] = [
  { label: 'plain slice line unchanged (regression)', text: 'SLICE: T-02 (parameter-tester)', expected: 'T-02' },
  { label: 'CSI color around the id is removed', text: `SLICE: ${CSI_RED}T-02${CSI_RESET} (parameter-tester)`, expected: 'T-02' },
  { label: 'OSC with BEL terminator is removed', text: `SLICE: ${OSC_BEL}T-02 (parameter-tester)`, expected: 'T-02' },
  { label: 'OSC with ST terminator is removed', text: `SLICE: ${OSC_ST}T-02 (parameter-tester)`, expected: 'T-02' },
  { label: 'CSI inside the parenthesized agent name does not leak into the id', text: `SLICE: T-02 (${CSI_RED}parameter-tester${CSI_RESET})`, expected: 'T-02' },
  { label: 'BiDi override inside the id is stripped', text: `SLICE: T${RLO}-02 (parameter-tester)`, expected: 'T-02' },
]
SLICE_ROWS.forEach((row, i) => {
  test(`B-282 row ${i + 1}: ${row.label}`, () => {
    const result = parseSpecialistSliceLine(`${row.text}\nbody`)
    expect(result).toBe(row.expected)
    expect(result).not.toContain(ESC)
  })
})

// B-283: parseUnfencedBlockedLines (BLOCKED: lines, returns tokens)
type BlockedRow = { label: string; text: string; expected: string[] }
const BLOCKED_ROWS: BlockedRow[] = [
  { label: 'plain BLOCKED line unchanged (regression)', text: 'BLOCKED: S1', expected: ['S1'] },
  { label: 'CSI color around the token is removed', text: `BLOCKED: ${CSI_RED}S1${CSI_RESET}`, expected: ['S1'] },
  { label: 'OSC with BEL terminator is removed', text: `BLOCKED: ${OSC_BEL}S1`, expected: ['S1'] },
  { label: 'OSC with ST terminator is removed', text: `BLOCKED: ${OSC_ST}S1`, expected: ['S1'] },
  { label: 'CSI in a bulleted BLOCKED line is removed', text: `- BLOCKED: ${CSI_RED}S1${CSI_RESET}`, expected: ['S1'] },
  { label: 'BiDi override inside the token is stripped', text: `BLOCKED: S${RLO}1`, expected: ['S1'] },
  {
    label: 'two lines, one escaped, are both returned clean in order',
    text: `BLOCKED: ${CSI_RED}S1${CSI_RESET}\nBLOCKED: S2`,
    expected: ['S1', 'S2'],
  },
]
BLOCKED_ROWS.forEach((row, i) => {
  test(`B-283 row ${i + 1}: ${row.label}`, () => {
    const result = parseUnfencedBlockedLines(`${row.text}\nbody`)
    expect(result).toEqual(row.expected)
    expect(result.join('|')).not.toContain(ESC)
  })
})

// B-284: sanitizeText itself (CSI and OSC removed before control/BiDi stripping)
type SanitizeRow = { label: string; input: string; expected: string }
const SANITIZE_ROWS: SanitizeRow[] = [
  { label: 'plain text unchanged (regression)', input: 'plain text', expected: 'plain text' },
  { label: 'bracket text without an ESC is not an escape sequence (regression)', input: 'a [31m b', expected: 'a [31m b' },
  { label: 'CSI color pair removes both sequences', input: `${CSI_RED} red ${CSI_RESET}`, expected: 'red' },
  { label: 'CSI with several parameters is removed', input: `${ESC}[1;31;4mbold${CSI_RESET}`, expected: 'bold' },
  { label: 'OSC with BEL terminator is removed', input: `${OSC_BEL}after`, expected: 'after' },
  { label: 'OSC with ST terminator is removed', input: `before ${OSC_ST}after`, expected: 'before after' },
  { label: 'BiDi override is stripped', input: `ab${RLO}cd`, expected: 'abcd' },
  { label: 'CSI and BiDi in one string are both removed', input: `${CSI_RED}a${RLO}b${CSI_RESET}`, expected: 'ab' },
]
SANITIZE_ROWS.forEach((row, i) => {
  test(`B-284 row ${i + 1}: ${row.label}`, () => {
    const result = sanitizeText(row.input)
    expect(result).toBe(row.expected)
    expect(result).not.toContain(ESC)
  })
})
