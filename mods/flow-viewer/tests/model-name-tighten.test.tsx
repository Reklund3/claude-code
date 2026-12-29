// Input-space tests for modelName's label rules: B-197, extended by MN-01 to MN-06.
//
// Terms:
//   suffix strips, in order: '@' to the end; '-v<digits>' with optional ':<digits>';
//     '-latest'; '-<8 digits>'.
//   remainder of a 'claude-' occurrence: the text from that 'claude-' to the end, with
//     the suffix strips applied and one leading 'claude-' removed.
//   family patterns: word-N-N, word-N, N-N-word, N-word.
//
// Rules, first match wins:
//   1. Trim. Reject non-strings, input over 256 characters, and input that is empty or
//      not printable ASCII. Drop one trailing '[...]', then trim the end again.
//   2. If the last 'claude-' has an empty remainder, the result is undefined.
//   3. Scan 'claude-' occurrences from last to first. The first remainder that matches
//      a family pattern gives { full, family }.
//   4. Otherwise take the rightmost 'claude-' that is at the start or directly after
//      '.', '/' or ':', and has a non-empty remainder. The result is { full: remainder }.
//   5. Otherwise the name stays whole: apply the suffix strips, but strip '@...' only if
//      no 'claude-' follows that '@'. Then apply the family patterns.
//   6. The 64-character cap applies to the chosen name, after slicing and stripping and
//      before formatting. Over 64 gives undefined.
//
// Tables, split by the rule that decides the result:
//   PARSED    - rule 3 (MN-01, MN-01b, MN-02)
//   DELIMITED - rule 4 (MN-03)
//   WHOLE     - rule 5 (MN-04, MN-04b)
//   NONE      - rule 2 (MN-05)
//   CAP       - rule 6 (MN-06)
//
// The order of the '-latest' and date strips is asserted in model-units.test.tsx.
import { expect, test } from 'claude-code/testing'
import { modelName } from '../hooks/model'

type ModelName = { full: string; family?: string }

const PARSED: { id: string; raw: string; shown: string; name: ModelName }[] = [
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-sonnet-4-5-v1:0',
    shown: 'word-N-N, -vN:N',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-opus-4-6-v1',
    shown: '-vN with no colon',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-sonnet-4-20250514-v1:0',
    shown: 'word-N, date',
    name: { full: 'sonnet 4', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
    shown: 'N-N-word',
    name: { full: 'sonnet 3.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-3-opus-20240229-v1:0',
    shown: 'N-word',
    name: { full: 'opus 3', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-sonnet-4-5-latest',
    shown: '-latest',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'corp-claude-opus-4-6-20250929',
    shown: 'date',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'vertex:claude-haiku-5-5@20250929',
    shown: '@ suffix',
    name: { full: 'haiku 5.5', family: 'haiku' },
  },
  {
    id: 'MN-01',
    raw: 'vertex/claude-3-5-sonnet-v2@20241022',
    shown: '@ strip runs before -v',
    name: { full: 'sonnet 3.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'us.anthropic.claude-opus-4-6[1m]',
    shown: 'bracket',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'anthropic/claude-opus-4-6',
    shown: 'after /',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'myclaude-sonnet-4-5',
    shown: 'after a letter',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'x_claude-opus-4-6',
    shown: 'after _',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'databricks-claude-sonnet-4-5',
    shown: 'after -',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-01',
    raw: 'a/b-claude-haiku-5-5',
    shown: '/ not adjacent',
    name: { full: 'haiku 5.5', family: 'haiku' },
  },
  {
    id: 'MN-01',
    raw: 'Anthropic claude-opus-4-6',
    shown: 'after a space',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: 'gateway@claude-opus-4-6',
    shown: 'after @',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01',
    raw: '@bedrock-claude-opus-4-6',
    shown: 'leading @',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-01b',
    raw: 'us.anthropic.claude-opus-4-6 [1m]',
    shown: 'space before the bracket is dropped',
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    id: 'MN-02',
    raw: 'us.anthropic.claude-sonnet-4-5@claude-staging',
    shown: 'walks back past an @claude- tag',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-02',
    raw: 'projects/acme/locations/us-east5/publishers/anthropic/models/claude-sonnet-4-5@claude-canary',
    shown: 'walks back in a resource path',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    id: 'MN-02',
    raw: 'x/claude-myclaude-4-5',
    shown: 'walks back past a mid-word claude-',
    name: { full: 'myclaude 4.5', family: 'myclaude' },
  },
  {
    id: 'MN-02',
    raw: 'corp-claude-claude-4-5',
    shown: 'walks back past an adjacent claude-',
    name: { full: 'claude 4.5', family: 'claude' },
  },
  {
    id: 'MN-02',
    raw: 'claude-gateway/my-claude-opus-4-6',
    shown: 'the last parseable claude- wins',
    name: { full: 'opus 4.6', family: 'opus' },
  },
]

PARSED.forEach((row) => {
  test(`${row.id} '${row.raw}' (${row.shown}) -> ${JSON.stringify(row.name)}`, () => {
    expect(modelName(row.raw)).toEqual(row.name)
  })
})

// MN-03: an unparsed id loses its provider prefix; the result has no family key.
const DELIMITED: { raw: string; full: string }[] = [
  { raw: 'anthropic.claude-mythos-preview', full: 'mythos-preview' },
  { raw: 'vertex:claude-mythos-preview', full: 'mythos-preview' },
  { raw: 'claude-mythos-preview', full: 'mythos-preview' },
  { raw: 'anthropic/claude-sonnet-4.5', full: 'sonnet-4.5' },
  { raw: 'claude-sonnet-4.5', full: 'sonnet-4.5' },
  { raw: '@anthropic/claude-sonnet-4.5', full: 'sonnet-4.5' },
  { raw: 'openrouter/anthropic/claude-3.7-sonnet', full: '3.7-sonnet' },
  { raw: 'openrouter/anthropic/claude-3.7-sonnet:thinking', full: '3.7-sonnet:thinking' },
  { raw: '~anthropic/claude-sonnet-latest[1m]', full: 'sonnet' },
  { raw: 'us.anthropic.claude-opus-4-6-thinking', full: 'opus-4-6-thinking' },
  { raw: 'us.anthropic.claude-opus-4-6-thinking-v1:0', full: 'opus-4-6-thinking' },
  { raw: 'us.anthropic.claude-opus-4-6-thinking@claude-staging', full: 'opus-4-6-thinking' },
  { raw: 'us.anthropic.claude-opus-4-6[1m]-v1:0', full: 'opus-4-6[1m]' },
  { raw: 'us.anthropic.claude-sonnet-4-5-latest-20250929', full: 'sonnet-4-5-latest' },
  { raw: 'anthropic.claude-v2:1', full: 'claude' },
  { raw: 'anthropic.claude-latest', full: 'claude' },
  { raw: 'anthropic.claude-20250929', full: 'claude' },
  { raw: 'claude-gateway/claude-opus-4-6-thinking', full: 'opus-4-6-thinking' },
  { raw: 'claude-corp-claude-proxy', full: 'corp-claude-proxy' },
  {
    raw: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-mythos-preview',
    full: 'mythos-preview',
  },
  {
    raw: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-opus-4-6-thinking-v1:0',
    full: 'opus-4-6-thinking',
  },
  {
    raw: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-5-sonnet-20240620-v1:0:200k',
    full: '3-5-sonnet-20240620-v1:0:200k',
  },
  {
    raw: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-instant-v1',
    full: 'instant',
  },
]

DELIMITED.forEach((row) => {
  test(`MN-03 '${row.raw}' -> { full: '${row.full}' } with no family key`, () => {
    const out = modelName(row.raw)
    expect(out).toEqual({ full: row.full })
    expect(out !== undefined && 'family' in out).toBe(false)
  })
})

// MN-04: any other name stays whole, less its suffixes. MN-04b is the known limit.
const WHOLE: { id: string; raw: string; name: ModelName }[] = [
  { id: 'MN-04', raw: 'corp-claude-proxy', name: { full: 'corp-claude-proxy' } },
  { id: 'MN-04', raw: 'corp-claude-proxy-v2', name: { full: 'corp-claude-proxy' } },
  { id: 'MN-04', raw: 'corp-claude-proxy@20250929', name: { full: 'corp-claude-proxy' } },
  {
    id: 'MN-04',
    raw: 'corp-claude-opus-4-6-thinking',
    name: { full: 'corp-claude-opus-4-6-thinking' },
  },
  { id: 'MN-04', raw: '@bedrock-claude-proxy', name: { full: '@bedrock-claude-proxy' } },
  {
    id: 'MN-04',
    raw: '@bedrock-claude-opus-4-6-thinking',
    name: { full: '@bedrock-claude-opus-4-6-thinking' },
  },
  { id: 'MN-04', raw: 'gateway@claude-proxy', name: { full: 'gateway@claude-proxy' } },
  { id: 'MN-04', raw: 'gateway@claude-proxy@20250929', name: { full: 'gateway@claude-proxy' } },
  {
    id: 'MN-04',
    raw: 'gateway@claude-opus-4-6-thinking',
    name: { full: 'gateway@claude-opus-4-6-thinking' },
  },
  { id: 'MN-04', raw: 'myclaude-4-5', name: { full: 'myclaude 4.5', family: 'myclaude' } },
  { id: 'MN-04b', raw: 'corp-claude-proxy-2', name: { full: 'proxy 2', family: 'proxy' } },
]

WHOLE.forEach((row) => {
  test(`${row.id} '${row.raw}' -> ${JSON.stringify(row.name)}`, () => {
    const out = modelName(row.raw)
    expect(out).toEqual(row.name)
    expect(out !== undefined && 'family' in out).toBe('family' in row.name)
  })
})

// MN-05: nothing after the last 'claude-' gives no label.
const NONE: string[] = [
  'claude-',
  'claude-claude-',
  'corp-claude-',
  'anthropic.claude-',
  'corp-claude-@20250929',
  'corp-claude-[1m]',
]

NONE.forEach((raw) => {
  test(`MN-05 '${raw}' -> undefined`, () => {
    expect(modelName(raw)).toBe(undefined)
  })
})

// MN-06: the 64-character cap applies to the chosen name. `name` undefined: no label.
const CAP: { label: string; raw: string; shown: string; name: ModelName | undefined }[] = [
  {
    label: "x*48 + '-claude-sonnet-4-5'",
    raw: 'x'.repeat(48) + '-claude-sonnet-4-5',
    shown: '{"full":"sonnet 4.5","family":"sonnet"}',
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    label: "'x-claude-' + a*60 + '-4-5' (64-character chosen name)",
    raw: 'x-claude-' + 'a'.repeat(60) + '-4-5',
    shown: "{ full: a*60 + ' 4.5', family: a*60 }",
    name: { full: 'a'.repeat(60) + ' 4.5', family: 'a'.repeat(60) },
  },
  {
    label: "'x-claude-' + a*61 + '-4-5' (65-character chosen name)",
    raw: 'x-claude-' + 'a'.repeat(61) + '-4-5',
    shown: 'undefined',
    name: undefined,
  },
  {
    label: "'anthropic/claude-' + a*64 (64 characters after the prefix)",
    raw: 'anthropic/claude-' + 'a'.repeat(64),
    shown: '{ full: a*64 } with no family key',
    name: { full: 'a'.repeat(64) },
  },
  {
    label: "'anthropic/claude-' + a*65 (65 characters after the prefix)",
    raw: 'anthropic/claude-' + 'a'.repeat(65),
    shown: 'undefined',
    name: undefined,
  },
  {
    label: "x*51 + '-claude-proxy' (64-character whole name)",
    raw: 'x'.repeat(51) + '-claude-proxy',
    shown: '{ full: the input unchanged } with no family key',
    name: { full: 'x'.repeat(51) + '-claude-proxy' },
  },
  {
    label: "x*52 + '-claude-proxy' (65-character whole name)",
    raw: 'x'.repeat(52) + '-claude-proxy',
    shown: 'undefined',
    name: undefined,
  },
]

CAP.forEach((row) => {
  test(`MN-06 ${row.label} -> ${row.shown}`, () => {
    const out = modelName(row.raw)
    if (row.name === undefined) {
      expect(out).toBe(undefined)
      return
    }
    expect(out).toEqual(row.name)
    expect(out !== undefined && 'family' in out).toBe('family' in row.name)
  })
})
