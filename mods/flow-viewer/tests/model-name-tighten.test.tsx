// Input-space tests for F-L3 (B-06): modelName slices at 'claude-' only when the
// 'claude-' is at the start of the name or right after one of '.', '/', ':'.
// A 'claude-' inside a word or after any other character leaves the name whole.
//
// Contract rows: `corp-claude-proxy` stays whole; `us.anthropic.claude-sonnet-4-5-v1:0`
// still gives `sonnet 4.5`. The optional swap of the '-latest' and date-suffix strips
// is NOT asserted. Rows here do not repeat the rows of model-units.test.tsx.
//
// Classes:
//   MID_WORD  - 'claude-' preceded by a letter, '-' or '_' (not a boundary): whole name,
//               no family key.
//   BOUNDARY  - 'claude-' at the start or after '.', '/', ':': still sliced and mapped.
import { expect, test } from 'claude-code/testing'
import { modelName } from '../hooks/model'

type ModelName = { full: string; family?: string }

const MID_WORD: { raw: string; shown: string }[] = [
  { raw: 'corp-claude-proxy', shown: "preceded by '-' (gateway name from the contract)" },
  { raw: 'myclaude-sonnet-4-5', shown: 'preceded by a letter (mid-word)' },
  { raw: 'x_claude-opus-4-6', shown: "preceded by '_' (not a boundary character)" },
  { raw: 'a/b-claude-haiku-5-5', shown: "a '/' earlier in the name, but 'claude-' itself follows '-'" },
  { raw: 'my-claude-opus-4-6', shown: "preceded by '-' with a family and version after it" },
]

MID_WORD.forEach((row) => {
  test(`modelName keeps '${row.raw}' whole (${row.shown}) -> { full } with no family key`, () => {
    const out = modelName(row.raw)
    expect(out).toEqual({ full: row.raw })
    expect(out !== undefined && 'family' in out).toBe(false)
  })
})

const BOUNDARY: { raw: string; shown: string; name: ModelName }[] = [
  {
    raw: 'claude-sonnet-4-5',
    shown: 'at the start of the name',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'us.anthropic.claude-sonnet-4-5-v1:0',
    shown: "after '.' with -v1:0 dropped (contract row)",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'anthropic/claude-opus-4-6',
    shown: "after '/'",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'vertex:claude-haiku-5-5@20250929',
    shown: "after ':' with @date dropped",
    name: { full: 'haiku 5.5', family: 'haiku' },
  },
  {
    raw: 'eu.anthropic.claude-sonnet-4-5-20250929-v1:0',
    shown: "after '.' with date and -v1:0 dropped",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
]

BOUNDARY.forEach((row) => {
  test(`modelName maps '${row.raw}' (${row.shown}) -> ${JSON.stringify(row.name)}`, () => {
    expect(modelName(row.raw)).toEqual(row.name)
  })
})
