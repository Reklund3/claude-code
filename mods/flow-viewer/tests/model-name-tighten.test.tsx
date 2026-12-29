// Input-space tests for F-L3 (B-06): modelName slices at the last 'claude-' only when
// the text after it parses as a family and version (word-N-N, word-N, N-N-word or
// N-word) once the '@...', '-v<digits>[:<digits>]', '-latest' and '-<8 digits>'
// suffixes are removed. The character before 'claude-' does not matter. Otherwise the
// name is not sliced; the usual suffix strips and family/version patterns then apply
// to the whole string.
//
// Contract rows: `corp-claude-proxy` stays whole; `us.anthropic.claude-sonnet-4-5-v1:0`
// still gives `sonnet 4.5`. The optional swap of the '-latest' and date-suffix strips
// is NOT asserted. Rows here do not repeat the rows of model-units.test.tsx.
//
// Classes:
//   PRECEDING - 'claude-' after a letter, '-' or '_': sliced and mapped when a family
//               and version follow; otherwise whole name, no family key.
//   BOUNDARY  - 'claude-' at the start or after '.', '/', ':': sliced and mapped.
//   PREFIXED  - 'claude-' after any other text, family and version following: sliced
//               and mapped.
//   UNSLICED  - 'claude-' followed by a version with no family: not sliced, and the
//               word-N-N pattern matches the whole string.
import { expect, test } from 'claude-code/testing'
import { modelName } from '../hooks/model'

type ModelName = { full: string; family?: string }

const PRECEDING: { raw: string; shown: string; name: ModelName }[] = [
  {
    raw: 'corp-claude-proxy',
    shown: "preceded by '-', no family and version after it (gateway name from the contract)",
    name: { full: 'corp-claude-proxy' },
  },
  {
    raw: 'myclaude-sonnet-4-5',
    shown: 'preceded by a letter (mid-word)',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'x_claude-opus-4-6',
    shown: "preceded by '_'",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'a/b-claude-haiku-5-5',
    shown: "a '/' earlier in the name, but 'claude-' itself follows '-'",
    name: { full: 'haiku 5.5', family: 'haiku' },
  },
  {
    raw: 'my-claude-opus-4-6',
    shown: "preceded by '-' with a family and version after it",
    name: { full: 'opus 4.6', family: 'opus' },
  },
]

PRECEDING.forEach((row) => {
  test(`modelName gives '${row.raw}' (${row.shown}) -> ${JSON.stringify(row.name)}`, () => {
    const out = modelName(row.raw)
    expect(out).toEqual(row.name)
    expect(out !== undefined && 'family' in out).toBe('family' in row.name)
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

const PREFIXED: { raw: string; label: string; shown: string; name: ModelName }[] = [
  {
    raw: 'databricks-claude-sonnet-4-5',
    label: "'databricks-claude-sonnet-4-5'",
    shown: "provider prefix ending in '-'",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'gateway@claude-opus-4-6',
    label: "'gateway@claude-opus-4-6'",
    shown: "after '@', which is not read as a suffix",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: '@bedrock-claude-opus-4-6',
    label: "'@bedrock-claude-opus-4-6'",
    shown: "leading '@' prefix",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'Anthropic claude-opus-4-6',
    label: "'Anthropic claude-opus-4-6'",
    shown: 'after a space',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'corp-claude-opus-4-6-20250929',
    label: "'corp-claude-opus-4-6-20250929'",
    shown: 'prefixed with a date suffix',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'claude-gateway/my-claude-opus-4-6',
    label: "'claude-gateway/my-claude-opus-4-6'",
    shown: "the last 'claude-' is the one sliced at",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'x'.repeat(48) + '-claude-sonnet-4-5',
    label: "x*48 + '-claude-sonnet-4-5'",
    shown: 'long prefix',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
]

PREFIXED.forEach((row) => {
  test(`modelName slices ${row.label} (${row.shown}) -> ${JSON.stringify(row.name)}`, () => {
    expect(modelName(row.raw)).toEqual(row.name)
  })
})

const UNSLICED: { raw: string; shown: string; name: ModelName }[] = [
  {
    raw: 'myclaude-4-5',
    shown: "no family after 'claude-', so word-N-N matches the whole string",
    name: { full: 'myclaude 4.5', family: 'myclaude' },
  },
]

UNSLICED.forEach((row) => {
  test(`modelName does not slice '${row.raw}' (${row.shown}) -> ${JSON.stringify(row.name)}`, () => {
    expect(modelName(row.raw)).toEqual(row.name)
  })
})
