// Unit tests for shipImage (hooks/usage-ship.ts): the base64 RGBA the usage ship
// is drawn from. The encoder inside it is not exported, so these tests pin its
// observable output: the string must decode to exactly WIDTH x HEIGHT x 4 bytes
// and must equal an independent encoding of those same bytes. A chunked encoder
// that replaces the single spread call has to keep this output identical.
import { expect, test } from 'claude-code/testing'
import { encodeBase64, shipImage as drawShip } from './usage-ship'
import type { Impact } from './usage-ship'

const WIDTH = 80
const HEIGHT = 52
const BYTES = WIDTH * HEIGHT * 4

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// Reference encoder, written here and not taken from the production file: the
// bytes are encoded three at a time with the base64 alphabet, padded with '='.
function referenceBase64(bytes: Uint8Array): string {
  let out = ''

  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    const word = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)

    out += ALPHABET[(word >> 18) & 63]
    out += ALPHABET[(word >> 12) & 63]
    out += b === undefined ? '=' : ALPHABET[(word >> 6) & 63]
    out += c === undefined ? '=' : ALPHABET[word & 63]
  }

  return out
}

// The decoded bytes of a shipImage result.
function decode(rgba: string): Uint8Array {
  const binary = atob(rgba)

  return Uint8Array.from(binary, ch => ch.charCodeAt(0))
}

// shipImage is typed as the ImageSource union; it always returns the raw-RGBA member.
type Raw = { rgba: string; width: number; height: number }

function shipImage(percent: number, elapsed: number, impact?: Impact): Raw {
  return drawShip(percent, elapsed, impact) as Raw
}

const IMPACT: Impact = { from: 70, to: 90, angle: 35, at: 0 }

const INPUTS: Array<[string, number, number, Impact | undefined]> = [
  ['an idle ship at 0 percent', 0, 0, undefined],
  ['an idle ship at 45 percent', 45, 1_000, undefined],
  ['an idle ship at 79 percent', 79, 500, undefined],
  ['a failed ship at 100 percent', 100, 0, undefined],
  ['an impact before the hit', 90, 100, IMPACT],
  ['an impact after the hit, mid drain', 90, 400, IMPACT],
  ['an impact that has finished', 90, 900, IMPACT],
  ['an impact that stays below failure', 60, 300, { from: 40, to: 60, angle: 200, at: 0 }],
]

test('shipImage reports the 80x52 size', () => {
  const image = shipImage(50, 0)

  expect(image.width).toBe(WIDTH)
  expect(image.height).toBe(HEIGHT)
})

for (const [name, percent, elapsed, impact] of INPUTS) {
  test(`shipImage rgba for ${name} decodes to 80*52*4 bytes`, () => {
    const { rgba } = shipImage(percent, elapsed, impact)

    expect(typeof rgba).toBe('string')
    expect(decode(rgba)).toHaveLength(BYTES)
  })

  test(`shipImage rgba for ${name} equals the reference encoding of its decoded bytes`, () => {
    const { rgba } = shipImage(percent, elapsed, impact)

    expect(rgba).toBe(referenceBase64(decode(rgba)))
  })

  test(`shipImage rgba for ${name} is the same on a second call`, () => {
    expect(shipImage(percent, elapsed, impact).rgba).toBe(shipImage(percent, elapsed, impact).rgba)
  })
}

test('shipImage rgba round-trips through atob and btoa with the bytes unchanged', () => {
  const { rgba } = shipImage(45, 1_000)
  const bytes = decode(rgba)

  expect(btoa(String.fromCharCode(...bytes))).toBe(rgba)
})

test('shipImage draws something: the decoded buffer is not all zero', () => {
  expect(decode(shipImage(45, 0).rgba).some(byte => byte !== 0)).toBe(true)
})

// encodeBase64 is the chunked encoder shipImage uses. A single spread call
// (String.fromCharCode(...bytes)) overflows the call stack on large input, so
// the encoder must handle a buffer far larger than the 80x52 image.
test('encodeBase64 encodes 300,000 bytes without throwing and equals the reference encoding', () => {
  const bytes = new Uint8Array(300_000)

  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 255

  let encoded = ''

  expect(() => {
    encoded = encodeBase64(bytes)
  }).not.toThrow()
  expect(encoded).toBe(referenceBase64(bytes))
})

test('encodeBase64 of an empty Uint8Array is the empty string', () => {
  expect(encodeBase64(new Uint8Array(0))).toBe('')
})

test('encodeBase64 of the bytes 0, 1, 2 is AAEC', () => {
  expect(encodeBase64(new Uint8Array([0, 1, 2]))).toBe('AAEC')
})
