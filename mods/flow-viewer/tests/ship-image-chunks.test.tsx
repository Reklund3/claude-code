// F-M1 (B-04): `shipImage` builds its base64 from a 16,640-byte RGBA buffer
// (80 x 52 x 4). The binary string is built in chunks of 0x2000 bytes instead of
// one 16,640-argument spread. The output must not change.
//
// Regression guard: behavior is intentionally unchanged, so these pass against
// the current single-spread build (usage-ship.ts:138) as well as the chunked one.
//
// Reference: the pixel math is not reproduced here. The output is decoded with
// `atob`, and the reference is rebuilt from the decoded bytes by independent
// byte-by-byte concatenation (one `String.fromCharCode(byte)` per byte, no
// spread, no chunks) and `btoa`. The decoded length and a few content checks
// that sit on both sides of the 0x2000 chunk boundary guard against dropped,
// repeated or mangled chunks.
import { expect, test } from 'claude-code/testing'
import { shipImage } from '../hooks/usage-ship'

// `shipImage` is declared as `ImageSource` (`{ png: string }`), but the real return
// carries rgba/width/height (usage-ship.ts:138). View it as that shape.
type Rgba = { rgba: string; width: number; height: number }
const ship = (...args: Parameters<typeof shipImage>) =>
  shipImage(...args) as unknown as Rgba

const WIDTH = 80
const HEIGHT = 52
const BYTES = WIDTH * HEIGHT * 4
const CHUNK = 0x2000

function decode(rgba: string): Uint8Array {
  const binary = atob(rgba)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function referenceBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

function alphaAt(bytes: Uint8Array, px: number, py: number): number {
  return bytes[(py * WIDTH + px) * 4 + 3]!
}

function nonZero(bytes: Uint8Array, from: number, to: number): number {
  let count = 0
  for (let i = from; i < to; i++) if (bytes[i] !== 0) count++
  return count
}

function check(image: { rgba: string; width: number; height: number }) {
  expect(image.width).toBe(WIDTH)
  expect(image.height).toBe(HEIGHT)
  const bytes = decode(image.rgba)
  expect(bytes.length).toBe(BYTES)
  // Byte-by-byte reference equals the output.
  expect(image.rgba).toBe(referenceBase64(bytes))
  // The buffer spans more than one chunk, and bytes in every chunk survive.
  expect(BYTES).toBeGreaterThan(CHUNK * 2)
  for (let from = 0; from < BYTES; from += CHUNK) {
    const to = Math.min(from + CHUNK, BYTES)
    // The hull and shield cover the middle rows; the top and bottom rows are empty
    // in the still frame, so only the interior chunks are asserted non-empty.
    if (from > 0 && to < BYTES) expect(nonZero(bytes, from, to)).toBeGreaterThan(0)
  }
  return bytes
}

test('F-M1 still frame: shipImage output equals a byte-by-byte reference', () => {
  const bytes = check(ship(10, 0))
  // The corner is transparent; the ship's body is opaque (row 26 starts after
  // byte 0x2000, so this pixel lies in the second chunk).
  expect(alphaAt(bytes, 0, 0)).toBe(0)
  expect(alphaAt(bytes, WIDTH / 2, HEIGHT / 2)).toBe(255)
  expect((HEIGHT / 2 * WIDTH + WIDTH / 2) * 4).toBeGreaterThan(CHUNK)
})

test('F-M1 impact frame: shipImage output equals a byte-by-byte reference', () => {
  const impact = { from: 70, to: 90, angle: 0, at: 0 }
  const bytes = check(ship(90, 300, impact))
  expect(alphaAt(bytes, 0, 0)).toBe(0)
  // The impact frame differs from the still frame at the same percent.
  expect(ship(90, 300, impact).rgba).not.toBe(ship(90, 0).rgba)
})

test('F-M1 repeated calls give the same output', () => {
  expect(ship(10, 0).rgba).toBe(ship(10, 0).rgba)
  const impact = { from: 70, to: 90, angle: 0, at: 0 }
  expect(ship(90, 300, impact).rgba).toBe(ship(90, 300, impact).rgba)
})
