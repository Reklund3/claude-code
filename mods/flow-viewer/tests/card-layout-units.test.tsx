// Unit tests for the pure card-layout helpers moved or added in hooks/card-layout.ts.
// This file imports them statically from '../hooks/card-layout':
//   fallbackParts(view, model, room): { model: string; effort: string }
//   codepoints(text: string): number
//   cardDrawable({ mode, width, status, fields }): boolean
//   messageRows(mode, message, cells): string[]
// plus the existing wrapMessage / fit behaviour through messageRows. Expected values are
// written out by hand; none is computed with the code under test.
//
// Covered:
//   codepoints   - empty, ASCII, an astral emoji (one code point, length 2), mixed text,
//                  a precomposed accented letter, a base letter plus combining mark.
//   fallbackParts - every branch: no level label (model fits / does not fit / absent),
//                  both fit (and the exact-room boundary), model fits but the level does not
//                  fit beside it (level alone), the level does not fit alone but the model
//                  does (model alone), neither fits, model too long but the level fits,
//                  `ran` wins over `set`, and code-point (not UTF-16) room accounting.
//   cardDrawable - nested: width >= 11 and every field is cell text, status ignored;
//                  flat: width - 2 >= max(7, status.length), first field non-empty and
//                  every field cell text.
//   messageRows  - nested: arrow plus text or placeholder, wrapped to two rows of `cells`
//                  with the two-space continuation, exact fit, no message; flat: a single
//                  fit() row, no arrow, no placeholder, no row without a message.
//
// All functions are pure, so the file needs no harness. A dynamic import() is not an
// alternative to the static import: the runner refuses it.
import { expect, test } from 'claude-code/testing'
import { cardDrawable, codepoints, fallbackParts, messageRows } from '../hooks/card-layout'
import { effortLabels } from '../hooks/effort'
import { modelName, modelSegment } from '../hooks/model'
import type { ModelName } from '../hooks/model'
import { isCellText } from '../hooks/render-text'

type View = Parameters<typeof effortLabels>[0]

// ---------------------------------------------------------------------------
// codepoints
// ---------------------------------------------------------------------------

const CODEPOINTS: { text: string; shown: string; count: number }[] = [
  { text: '', shown: "''", count: 0 },
  { text: 'abc', shown: "'abc'", count: 3 },
  { text: '😀', shown: 'one emoji (UTF-16 length 2)', count: 1 },
  { text: 'a😀b', shown: "'a😀b' (mixed)", count: 3 },
  { text: '😀😀', shown: 'two emoji', count: 2 },
  { text: 'é', shown: "precomposed 'é' (U+00E9)", count: 1 },
  { text: 'é', shown: "'e' + combining acute (two code points)", count: 2 },
  { text: 'Café ☕', shown: "'Café ☕'", count: 6 },
]

test('codepoints guard: the emoji row really is two UTF-16 units', () => {
  expect('😀'.length).toBe(2)
})

CODEPOINTS.forEach((row) => {
  test(`codepoints counts ${row.shown} as ${row.count}`, () => {
    expect(codepoints(row.text)).toBe(row.count)
  })
})

// ---------------------------------------------------------------------------
// fallbackParts
// ---------------------------------------------------------------------------

const OPUS: ModelName = { full: 'opus 4.7', family: 'opus' } // ' · opus 4.7' is 11 code points
const LONG: ModelName = { full: 'x'.repeat(20) } // ' · ' + 20 = 23 code points
const EMOJI: ModelName = { full: '😀' } // ' · 😀' is 4 code points, UTF-16 length 5
const RAN_HIGH: View = { ran: 'high' } // ' · high' is 7 code points
const SET_HIGH: View = { set: 'high' } // ' · set high' is 11 code points
const SET_MEDIUM: View = { set: 'medium' } // ' · set medium' is 13 code points

const OPUS_SEG = ' · opus 4.7'
const RAN_SEG = ' · high'
const SET_SEG = ' · set high'
const SET_MEDIUM_SEG = ' · set medium'

type PartsRow = {
  name: string
  view: View
  model: ModelName | undefined
  room: number
  expected: { model: string; effort: string }
}

const PARTS: PartsRow[] = [
  // no level label: only the model segment, the `effort` part is always ''
  { name: 'no effort, model fits exactly (room 11)', view: {}, model: OPUS, room: 11, expected: { model: OPUS_SEG, effort: '' } },
  { name: 'no effort, model fits with room to spare (room 40)', view: {}, model: OPUS, room: 40, expected: { model: OPUS_SEG, effort: '' } },
  { name: 'no effort, model one short of fitting (room 10)', view: {}, model: OPUS, room: 10, expected: { model: '', effort: '' } },
  { name: 'no effort, room 0', view: {}, model: OPUS, room: 0, expected: { model: '', effort: '' } },
  { name: 'no effort and no model', view: {}, model: undefined, room: 50, expected: { model: '', effort: '' } },
  { name: 'no effort, emoji model counts by code point (room 4)', view: {}, model: EMOJI, room: 4, expected: { model: ' · 😀', effort: '' } },
  { name: 'no effort, emoji model one short (room 3)', view: {}, model: EMOJI, room: 3, expected: { model: '', effort: '' } },

  // both fit: 11 + 7 = 18
  { name: 'both fit exactly (room 18)', view: RAN_HIGH, model: OPUS, room: 18, expected: { model: OPUS_SEG, effort: RAN_SEG } },
  { name: 'both fit with room to spare (room 60)', view: RAN_HIGH, model: OPUS, room: 60, expected: { model: OPUS_SEG, effort: RAN_SEG } },
  { name: 'set effort, both fit exactly (room 22)', view: SET_HIGH, model: OPUS, room: 22, expected: { model: OPUS_SEG, effort: SET_SEG } },
  { name: 'ran wins over set, both fit (room 18)', view: { ran: 'high', set: 'max' }, model: OPUS, room: 18, expected: { model: OPUS_SEG, effort: RAN_SEG } },
  { name: 'emoji model counted by code point, both fit (room 11)', view: RAN_HIGH, model: EMOJI, room: 11, expected: { model: ' · 😀', effort: RAN_SEG } },

  // model fits but the level does not fit beside it: the level alone gets the whole room
  { name: 'effort alone when beside the model it is one short (room 17)', view: RAN_HIGH, model: OPUS, room: 17, expected: { model: '', effort: RAN_SEG } },
  { name: 'effort alone, room exactly its own width (room 7)', view: RAN_HIGH, model: OPUS, room: 7, expected: { model: '', effort: RAN_SEG } },
  { name: 'set effort alone (room 21)', view: SET_HIGH, model: OPUS, room: 21, expected: { model: '', effort: SET_SEG } },
  { name: 'effort alone, emoji model one short (room 10)', view: RAN_HIGH, model: EMOJI, room: 10, expected: { model: '', effort: RAN_SEG } },

  // model too long for the room, the level fits alone
  { name: 'effort alone, model too long (room 7)', view: RAN_HIGH, model: LONG, room: 7, expected: { model: '', effort: RAN_SEG } },
  { name: 'effort alone, no model (room 7)', view: RAN_HIGH, model: undefined, room: 7, expected: { model: '', effort: RAN_SEG } },

  // the level does not fit alone but the model does: the model alone
  { name: 'model alone, level does not fit (room 12)', view: SET_MEDIUM, model: OPUS, room: 12, expected: { model: OPUS_SEG, effort: '' } },
  { name: 'model alone, exact (room 11)', view: SET_MEDIUM, model: OPUS, room: 11, expected: { model: OPUS_SEG, effort: '' } },
  { name: 'level has priority over the model when only one fits (room 13)', view: SET_MEDIUM, model: OPUS, room: 13, expected: { model: '', effort: SET_MEDIUM_SEG } },
  { name: 'both fit exactly, long level (room 24)', view: SET_MEDIUM, model: OPUS, room: 24, expected: { model: OPUS_SEG, effort: SET_MEDIUM_SEG } },
  { name: 'both one short, level alone (room 23)', view: SET_MEDIUM, model: OPUS, room: 23, expected: { model: '', effort: SET_MEDIUM_SEG } },
  { name: 'emoji model alone, level does not fit (room 6)', view: RAN_HIGH, model: EMOJI, room: 6, expected: { model: ' · 😀', effort: '' } },
  { name: 'emoji model alone, exact (room 4)', view: RAN_HIGH, model: EMOJI, room: 4, expected: { model: ' · 😀', effort: '' } },

  // neither fits
  { name: 'neither fits (room 10: the model is one short and the level does not fit)', view: SET_MEDIUM, model: OPUS, room: 10, expected: { model: '', effort: '' } },
  { name: 'neither fits, emoji model (room 3)', view: RAN_HIGH, model: EMOJI, room: 3, expected: { model: '', effort: '' } },
  { name: 'neither fits (room 0)', view: RAN_HIGH, model: OPUS, room: 0, expected: { model: '', effort: '' } },
  { name: 'effort set, no model, too small (room 10)', view: SET_HIGH, model: undefined, room: 10, expected: { model: '', effort: '' } },
]

test('fallbackParts guard: the hand-written segments match the model and effort helpers', () => {
  expect(modelSegment(OPUS, 100)).toBe(OPUS_SEG)
  expect(modelName('claude-opus-4-7')).toEqual(OPUS)
  expect(effortLabels(RAN_HIGH)[0]?.text).toBe('high')
  expect(effortLabels(SET_HIGH)[0]?.text).toBe('set high')
  expect(effortLabels({}).length).toBe(0)
})

PARTS.forEach((row) => {
  test(`fallbackParts: ${row.name}`, () => {
    expect(fallbackParts(row.view, row.model, row.room)).toEqual(row.expected)
  })
})

// ---------------------------------------------------------------------------
// cardDrawable
// ---------------------------------------------------------------------------

const WIDE = '日本語'
const CTRL = 'a\u0007b'

test('cardDrawable guard: the non-cell-text samples really are not cell text', () => {
  expect(isCellText(WIDE)).toBe(false)
  expect(isCellText('😀')).toBe(false)
  expect(isCellText(CTRL)).toBe(false)
  expect(isCellText('Café')).toBe(true)
  expect(isCellText('')).toBe(true)
})

type DrawRow = { name: string; width: number; status: string; fields: string[]; expected: boolean }

const NESTED: DrawRow[] = [
  { name: 'width 10 is too narrow', width: 10, status: 'running', fields: ['title', 'label'], expected: false },
  { name: 'width 11 is the narrowest drawable', width: 11, status: 'running', fields: ['title', 'label'], expected: true },
  { name: 'width 12 is drawable', width: 12, status: 'running', fields: ['title', 'label'], expected: true },
  { name: 'width 80 is drawable', width: 80, status: 'running', fields: ['title', 'label'], expected: true },
  { name: 'width 0 is not drawable', width: 0, status: '', fields: [], expected: false },
  { name: 'no fields at width 11', width: 11, status: 'running', fields: [], expected: true },
  { name: 'no fields at width 10', width: 10, status: 'running', fields: [], expected: false },
  { name: 'empty strings are cell text', width: 11, status: 'running', fields: ['', ''], expected: true },
  { name: 'accented Latin letters are cell text', width: 11, status: 'running', fields: ['Café', 'Ångström'], expected: true },
  { name: 'a wide CJK field is not drawable', width: 11, status: 'running', fields: ['title', WIDE], expected: false },
  { name: 'an emoji in the first field is not drawable', width: 20, status: 'running', fields: ['😀', 'label'], expected: false },
  { name: 'a control character in the last field is not drawable', width: 20, status: 'running', fields: ['title', 'label', CTRL], expected: false },
  { name: 'a long status is ignored', width: 11, status: 'x'.repeat(50), fields: ['title'], expected: true },
  { name: 'a non-cell-text status is ignored', width: 11, status: WIDE, fields: ['title'], expected: true },
]

NESTED.forEach((row) => {
  test(`cardDrawable nested: ${row.name}`, () => {
    expect(cardDrawable({ mode: 'nested', width: row.width, status: row.status, fields: row.fields })).toBe(row.expected)
  })
})

// 'running' is 7 characters; 'waiting-more' is 12.
const FLAT: DrawRow[] = [
  { name: 'status of 7 at width 8 (inside 6 < 7)', width: 8, status: 'running', fields: ['name'], expected: false },
  { name: 'status of 7 at width 9 (inside 7)', width: 9, status: 'running', fields: ['name'], expected: true },
  { name: 'status of 3 at width 8 (inside 6 < 7 floor)', width: 8, status: 'new', fields: ['name'], expected: false },
  { name: 'status of 3 at width 9 (inside 7)', width: 9, status: 'new', fields: ['name'], expected: true },
  { name: 'empty status at width 8', width: 8, status: '', fields: ['name'], expected: false },
  { name: 'empty status at width 9', width: 9, status: '', fields: ['name'], expected: true },
  { name: 'status of 12 at width 13 (inside 11 < 12)', width: 13, status: 'waiting-more', fields: ['name'], expected: false },
  { name: 'status of 12 at width 14 (inside 12)', width: 14, status: 'waiting-more', fields: ['name'], expected: true },
  { name: 'wide card with a short status', width: 80, status: 'idle', fields: ['name'], expected: true },
  { name: 'empty first field', width: 20, status: 'running', fields: ['', 'next'], expected: false },
  { name: 'empty only field', width: 20, status: 'running', fields: [''], expected: false },
  { name: 'empty second field with a non-empty first', width: 20, status: 'running', fields: ['name', ''], expected: true },
  { name: 'accented first field', width: 20, status: 'running', fields: ['Zoë'], expected: true },
  { name: 'wide CJK first field', width: 20, status: 'running', fields: [WIDE], expected: false },
  { name: 'wide CJK second field', width: 20, status: 'running', fields: ['name', WIDE], expected: false },
  { name: 'emoji second field', width: 20, status: 'running', fields: ['name', '😀'], expected: false },
  { name: 'narrow width wins over good fields', width: 5, status: 'running', fields: ['name', 'label'], expected: false },
]

FLAT.forEach((row) => {
  test(`cardDrawable flat: ${row.name}`, () => {
    expect(cardDrawable({ mode: 'flat', width: row.width, status: row.status, fields: row.fields })).toBe(row.expected)
  })
})

test('cardDrawable: width 11 differs between modes only through the status rule', () => {
  // flat at width 11 has inside 9, so a 10-character status does not fit; nested ignores status.
  const status = 'abcdefghij'
  expect(cardDrawable({ mode: 'flat', width: 11, status, fields: ['name'] })).toBe(false)
  expect(cardDrawable({ mode: 'nested', width: 11, status, fields: ['name'] })).toBe(true)
})

// ---------------------------------------------------------------------------
// messageRows
// ---------------------------------------------------------------------------

type Dir = 'down' | 'up'
type Msg = { dir: Dir; text: string } | undefined
type RowsCase = { name: string; message: Msg; cells: number; expected: string[] }

// Every nested expectation below is two rows of exactly `cells` characters; the tests
// also assert that, so a miscounted literal here shows up as its own failure.
const NESTED_ROWS: RowsCase[] = [
  // short messages: one row of text, one blank row
  { name: 'down, short text', message: { dir: 'down', text: 'hello' }, cells: 10, expected: ['▶ hello   ', '          '] },
  { name: 'up, short text', message: { dir: 'up', text: 'hello' }, cells: 10, expected: ['◀ hello   ', '          '] },
  // exactly fits: '▶ abcd' is 6
  { name: 'down, text exactly fits', message: { dir: 'down', text: 'abcd' }, cells: 6, expected: ['▶ abcd', '      '] },
  // placeholders
  { name: 'down, empty text uses (no prompt)', message: { dir: 'down', text: '' }, cells: 20, expected: ['▶ (no prompt)       ', '                    '] },
  { name: 'up, empty text uses (no text)', message: { dir: 'up', text: '' }, cells: 15, expected: ['◀ (no text)    ', '               '] },
  // wraps at the last space within the width: '▶ the quick brown fox' (21) at 12
  { name: 'down, wraps at a space with the two-space continuation', message: { dir: 'down', text: 'the quick brown fox' }, cells: 12, expected: ['▶ the quick ', '  brown fox '] },
  { name: 'up, wraps the same way', message: { dir: 'up', text: 'the quick brown fox' }, cells: 12, expected: ['◀ the quick ', '  brown fox '] },
  // one character over: hard break because the only space is the one after the arrow
  { name: 'one character over, unbroken word breaks at the width', message: { dir: 'down', text: 'abcde' }, cells: 6, expected: ['▶ abcd', '  e   '] },
  // long unbroken word: continuation row truncated with an ellipsis
  { name: 'long unbroken word, second row truncated', message: { dir: 'down', text: 'abcdefghijklmnop' }, cells: 8, expected: ['▶ abcdef', '  ghijk…'] },
  // placeholder wraps too
  { name: 'placeholder wraps and truncates', message: { dir: 'down', text: '' }, cells: 8, expected: ['▶ (no   ', '  promp…'] },
  // no message: two blank rows
  { name: 'no message gives two blank rows', message: undefined, cells: 5, expected: ['     ', '     '] },
  { name: 'no message, wide', message: undefined, cells: 12, expected: ['            ', '            '] },
]

NESTED_ROWS.forEach((row) => {
  test(`messageRows nested: ${row.name}`, () => {
    const rows = messageRows('nested', row.message, row.cells)
    expect(rows).toEqual(row.expected)
    expect(rows.length).toBe(2)
    rows.forEach((line: string) => expect(Array.from(line).length).toBe(row.cells))
  })
})

const FLAT_ROWS: RowsCase[] = [
  { name: 'down, short text is padded', message: { dir: 'down', text: 'hello' }, cells: 8, expected: ['hello   '] },
  { name: 'up, short text is padded, no arrow', message: { dir: 'up', text: 'hello' }, cells: 8, expected: ['hello   '] },
  { name: 'text exactly fits', message: { dir: 'down', text: 'abcdefgh' }, cells: 8, expected: ['abcdefgh'] },
  { name: 'one character over is truncated with an ellipsis', message: { dir: 'down', text: 'abcdefghi' }, cells: 8, expected: ['abcdefg…'] },
  { name: 'long text is truncated, not wrapped', message: { dir: 'up', text: 'the quick brown fox' }, cells: 12, expected: ['the quick b…'] },
  { name: 'down, empty text is one blank row, no placeholder', message: { dir: 'down', text: '' }, cells: 4, expected: ['    '] },
  { name: 'up, empty text is one blank row, no placeholder', message: { dir: 'up', text: '' }, cells: 4, expected: ['    '] },
  { name: 'no message gives no rows', message: undefined, cells: 8, expected: [] },
]

FLAT_ROWS.forEach((row) => {
  test(`messageRows flat: ${row.name}`, () => {
    const rows = messageRows('flat', row.message, row.cells)
    expect(rows).toEqual(row.expected)
    rows.forEach((line: string) => expect(Array.from(line).length).toBe(row.cells))
  })
})

test('messageRows flat: the direction does not change the row', () => {
  const down = messageRows('flat', { dir: 'down', text: 'same text' }, 12)
  const up = messageRows('flat', { dir: 'up', text: 'same text' }, 12)
  expect(down).toEqual(['same text   '])
  expect(up).toEqual(down)
})
