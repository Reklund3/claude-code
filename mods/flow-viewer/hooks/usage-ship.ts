import type { ImageSource } from 'claude-code'

type Point = readonly [number, number]
type Color = readonly [number, number, number]

const WIDTH = 80
const HEIGHT = 52
const FAILURE = 80
const HIT_AT = 215
export const IMPACT_MS = 800

const SHIELD: Color = [155, 216, 174]
const AMBER: Color = [255, 195, 77]
const DANGER: Color = [255, 160, 174]
const HULL_BLUE: Color = [145, 182, 255]
const HULL_LIGHT: Color = [237, 241, 252]

// The silhouette and its three pieces are from the approved preview.
const CORE: Point[] = [[0, .09], [.38, .28], [.69, .28], [1, .5], [.69, .72], [.38, .72], [0, .91], [.16, .5]]
const TAIL: Point[] = [[0, .09], [.38, .28], [.38, .72], [0, .91], [.16, .5]]
const BODY: Point[] = [[.38, .28], [.69, .28], [.69, .72], [.38, .72]]
const NOSE: Point[] = [[.69, .28], [1, .5], [.69, .72]]

export type Impact = { from: number; to: number; angle: number; at: number }

function unit(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function mix(from: Color, to: Color, amount: number): Color {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ]
}

function contains(points: Point[], x: number, y: number): boolean {
  let inside = false
  let previous = points[points.length - 1]!
  for (const point of points) {
    if ((point[1] > y) !== (previous[1] > y)
      && x < point[0] + (previous[0] - point[0]) * (y - point[1]) / (previous[1] - point[1])) {
      inside = !inside
    }
    previous = point
  }
  return inside
}

function glow(x: number, y: number, width: number, height: number): number {
  const radius = Math.hypot(x / width, y / height)
  return unit(1 - Math.abs(radius - .72) / .28)
}

function blend(pixels: Uint8ClampedArray, index: number, color: Color, alpha: number) {
  if (alpha <= 0) return
  const under = pixels[index + 3]! / 255 * (1 - alpha)
  const out = under + alpha
  for (const channel of [0, 1, 2] as const) {
    pixels[index + channel] = (color[channel] * alpha + pixels[index + channel]! * under) / out
  }
  pixels[index + 3] = out * 255
}

function charge(percent: number): number {
  return percent >= FAILURE ? 0 : unit((100 - percent) / 100)
}

function damage(percent: number): number {
  return percent >= FAILURE ? 1 + (Math.min(100, percent) - FAILURE) / 4 : 0
}

type HullPiece = { polygon: Point[]; x: number; y: number }

function shipPieces(separation: number): HullPiece[] {
  if (separation === 0) return [{ polygon: CORE, x: 0, y: 0 }]
  return [
    { polygon: TAIL, x: -.8 * separation, y: .55 * separation },
    { polygon: BODY, x: 0, y: -.65 * separation },
    { polygon: NOSE, x: separation, y: .3 * separation },
  ]
}

export function shipImage(percent: number, elapsed: number, impact?: Impact): ImageSource {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4)
  const running = impact && elapsed >= 0 && elapsed < IMPACT_MS ? impact : undefined
  const afterHit = elapsed - HIT_AT
  const drain = unit(afterHit / 370)
  const collapses = running && running.from < FAILURE && running.to >= FAILURE
  const current = running ? running.from + (percent - running.from) * drain : percent
  const previousCharge = running ? charge(running.from) : charge(percent)
  const remaining = collapses && afterHit >= 0 ? 0 : previousCharge + (charge(percent) - previousCharge) * (running ? drain : 1)
  const separation = running && afterHit < 0 ? damage(running.from)
    : running ? damage(running.from) + (damage(percent) - damage(running.from)) * (.2 + .8 * unit(afterHit / 520))
      : damage(percent)
  const strength = Math.min(remaining * 4, .4 + .6 * remaining)
  const shieldScale = .8 + .2 * remaining
  const shieldColor = mix(SHIELD, AMBER, unit((current - 74) / 6))
  const angle = (running?.angle ?? 0) * Math.PI / 180
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const recoilLimit = running ? Math.min(4, 1.75 + (running.to - running.from) * .075) : 0
  const recoilProgress = unit(afterHit / 300)
  const recoil = afterHit > 0 ? recoilLimit * Math.sin(recoilProgress * 5 * Math.PI) * (1 - recoilProgress) : 0
  const pieces = shipPieces(separation)
  const projectile = running && elapsed < HIT_AT
  const projectileTip = -36 + 18 * unit(elapsed / HIT_AT)
  const burstTime = unit(afterHit / 560)
  const burst = collapses && afterHit >= 0 ? unit(burstTime * 6) * (1 - burstTime) : 0
  const impactGlow = running && afterHit >= 0 ? (1 - unit(afterHit / 520)) * Math.min(1, afterHit / 35) : 0

  for (let py = 0; py < HEIGHT; py++) {
    const y = py + .5 - HEIGHT / 2
    for (let px = 0; px < WIDTH; px++) {
      const x = px + .5 - WIDTH / 2
      const index = (py * WIDTH + px) * 4
      blend(pixels, index, shieldColor, glow(x, y, 23 * shieldScale, 20 * shieldScale) * strength)
      for (const piece of pieces) {
        const u = (x - recoil * dx - piece.x + 10) / 20
        const v = (y - recoil * dy - piece.y + 7) / 14
        if (contains(piece.polygon, u, v)) blend(pixels, index, mix(HULL_BLUE, HULL_LIGHT, unit(u)), 1)
      }
      const along = x * dx + y * dy
      const cross = y * dx - x * dy
      if (projectile && Math.abs(cross) < 1.1) {
        const behind = projectileTip - along
        if (behind >= 0 && behind < 8) blend(pixels, index, DANGER, 1 - behind / 8)
      }
      blend(pixels, index, DANGER, impactGlow * unit(1 - Math.hypot(along + 17, cross) / 8))
      if (burst > 0) {
        const scale = .75 + .5 * burstTime
        blend(pixels, index, DANGER, glow(x, y, 27 * scale, 24 * scale) * burst)
      }
    }
  }

  return { rgba: encodeBase64(pixels), width: WIDTH, height: HEIGHT }
}

export function encodeBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  const CHUNK = 8192
  const pieces: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) {
    pieces.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)))
  }
  return btoa(pieces.join(''))
}
