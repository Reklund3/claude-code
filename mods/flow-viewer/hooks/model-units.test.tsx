// Unit tests for the pure model-name helpers of the flow-viewer.
// hooks/model.ts does NOT exist yet; this file imports it statically from './model'
// (the runner refuses a dynamic import()). Until model.ts is created the file fails
// on that import: EXPECTED-RED (RED-BY-COMPILE).
//
// SIGNATURES (from the design, as relayed by test-lead; every signature assumption
// lives here and nowhere else):
//   type ModelName = { full: string; family?: string }
//   modelName(raw: unknown): ModelName | undefined
//       a family-and-version form gives { full: 'sonnet 4.5', family: 'sonnet' };
//       a plain name with no family gives { full: 'haiku' } or { full: 'test-model' }
//       with NO family key; undefined means no label
//   modelTexts(name: ModelName | undefined): string[]
//       tiers longest first: [full, family] when there is a family, else [full];
//       undefined -> []
// borderPick and modelSegment are deliberately not tested.
// No contract behavior is asserted here; B-197 belongs to T-03.
//
// Covered:
//   modelName  - the name rule: family + version from the dated, regional, provider-
//                prefixed, '@'-dated, '[1m]' and old-order (claude-3-5-sonnet) forms;
//                family-only merging (no family key); pass-through of an unrecognised
//                plain name (no family key); the empty string, non-ASCII and over-long
//                strings; non-string inputs.
//   modelTexts - tiers longest first; one tier without a family; [] for no name.
import { expect, test } from 'claude-code/testing'
import { modelName, modelTexts } from './model'

type ModelName = { full: string; family?: string }

// ---------------------------------------------------------------------------
// modelName
// ---------------------------------------------------------------------------

const NAMES: { raw: unknown; shown: string; name: ModelName }[] = [
  {
    raw: 'claude-haiku-5-5',
    shown: "'claude-haiku-5-5' (family + minor version)",
    name: { full: 'haiku 5.5', family: 'haiku' },
  },
  {
    raw: 'claude-sonnet-4-5-20250929',
    shown: "'claude-sonnet-4-5-20250929' (date suffix dropped)",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
    shown: "'us.anthropic.claude-sonnet-4-5-20250929-v1:0' (regional provider prefix and -v1:0 dropped)",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'claude-sonnet-4-5@20250929',
    shown: "'claude-sonnet-4-5@20250929' (@date dropped)",
    name: { full: 'sonnet 4.5', family: 'sonnet' },
  },
  {
    raw: 'claude-opus-4-6[1m]',
    shown: "'claude-opus-4-6[1m]' ([1m] dropped)",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'claude-opus-4-6',
    shown: "'claude-opus-4-6' (same name as the [1m] form)",
    name: { full: 'opus 4.6', family: 'opus' },
  },
  {
    raw: 'claude-3-5-sonnet-20241022',
    shown: "'claude-3-5-sonnet-20241022' (version before family)",
    name: { full: 'sonnet 3.5', family: 'sonnet' },
  },
  {
    raw: 'claude-3-opus-20240229',
    shown: "'claude-3-opus-20240229' (major-only version before family)",
    name: { full: 'opus 3', family: 'opus' },
  },
  // CONTRACT-INFERRED (review finding F6): the length cap applies after the provider
  // prefix is stripped, not to the raw input. B-197 says a 65-character printable
  // name gives none; this raw input is 85 characters, but what remains is short.
  {
    raw: 'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-5-sonnet-20240620-v1:0',
    shown: "an 85-character Bedrock ARN (cap applies after the prefix is stripped, not to the raw input)",
    name: { full: 'sonnet 3.5', family: 'sonnet' },
  },
]

NAMES.forEach((row) => {
  test(`modelName maps ${row.shown} -> ${JSON.stringify(row.name)}`, () => {
    expect(modelName(row.raw)).toEqual(row.name)
  })
})

test("modelName gives 'claude-opus-4-6[1m]' and 'claude-opus-4-6' the same name", () => {
  expect(modelName('claude-opus-4-6[1m]')).toEqual(modelName('claude-opus-4-6'))
})

// Plain names with no family: { full } and NO family key (the key must be absent).
const PLAIN: { raw: string; shown: string }[] = [
  { raw: 'haiku', shown: "'haiku' (family-only tier merges versions)" },
  { raw: 'test-model', shown: "'test-model' (unrecognised plain name passes through)" },
  // INFERRED BOUNDARY: not stated as its own row in the contract; it follows from
  // "a 65-printable-character string is none", so 64 printable characters is accepted.
  { raw: 'a'.repeat(64), shown: "64 printable characters ('a' x 64), inferred upper boundary" },
]

PLAIN.forEach((row) => {
  test(`modelName maps ${row.shown} -> { full } with no family key`, () => {
    const out = modelName(row.raw)
    expect(out).toEqual({ full: row.raw })
    expect(out !== undefined && 'family' in out).toBe(false)
  })
})

const NO_NAME: { raw: unknown; shown: string }[] = [
  { raw: '', shown: "'' (empty string)" },
  { raw: 'Résumé-model', shown: "'Résumé-model' (non-ASCII)" },
  // This is the B-197 anchor (review finding F6): a 65-character printable plain name
  // gives none; the cap applies to the name left after the provider prefix is stripped.
  { raw: 'a'.repeat(65), shown: "65 printable characters ('a' x 65, one past the limit)" },
  { raw: undefined, shown: 'undefined' },
  { raw: null, shown: 'null' },
  { raw: 42, shown: '42 (number)' },
  { raw: {}, shown: '{} (object)' },
]

NO_NAME.forEach((row) => {
  test(`modelName rejects ${row.shown} -> undefined`, () => {
    expect(modelName(row.raw)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// modelTexts
// ---------------------------------------------------------------------------

const TEXTS: { name: ModelName | undefined; shown: string; tiers: string[] }[] = [
  {
    name: { full: 'sonnet 5.5', family: 'sonnet' },
    shown: "{ full: 'sonnet 5.5', family: 'sonnet' } (longest first)",
    tiers: ['sonnet 5.5', 'sonnet'],
  },
  { name: { full: 'haiku' }, shown: "{ full: 'haiku' } (no family, one tier)", tiers: ['haiku'] },
  { name: { full: 'test-model' }, shown: "{ full: 'test-model' } (no family, one tier)", tiers: ['test-model'] },
  { name: undefined, shown: 'undefined (no name)', tiers: [] },
]

TEXTS.forEach((row) => {
  test(`modelTexts(${row.shown}) -> ${JSON.stringify(row.tiers)}`, () => {
    expect(modelTexts(row.name)).toEqual(row.tiers)
  })
})
