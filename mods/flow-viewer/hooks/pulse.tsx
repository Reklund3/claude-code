import type { ClientSurface, RenderElement } from 'claude-code'
import type { PacketTransit } from './packetRoutes'

type PulseProps = { resting: string; transits: PacketTransit[]; arrow: number }
type Frame = { resting: string; arrow: number; hideArrow: boolean; lit: Map<string, PacketTransit> }
type Pulse = {
  input: PulseProps
  ages: Map<string, number>
  notified: Set<string>
  timer?: () => void
  frame?: Frame
}
type Surface = ClientSurface<{ pulse: Pulse }>

const FRAME_MS = 50
const HEAVY: Record<string, string> = { '│': '┃', '└': '┗', '├': '┠' }

export function shouldPostArrival(packetId: string, focused: boolean, notified: Set<string>): boolean {
  if (!focused || notified.has(packetId)) return false

  notified.add(packetId)
  return true
}

function paint({ elements: { Text } }: Surface, frame: Frame): RenderElement {
  const rows = frame.resting.split('\n')
  const text = rows.flatMap((line, row) => [
    ...Array.from(line).map((glyph, column) => {
      if (frame.hideArrow && row === 1 && column === frame.arrow) return '─'

      const transit = frame.lit.get(`${row}:${column}`)
      return transit ? <Text bold color={transit.color}>{HEAVY[glyph] ?? glyph}</Text> : glyph
    }),
    ...(row === rows.length - 1 ? [] : ['\n']),
  ])

  return <Text>{text}</Text>
}

export default function pulse(props: PulseProps, surface: Surface): RenderElement {
  const current: Pulse = surface.state?.pulse ?? {
    input: props,
    ages: new Map(),
    notified: new Set(),
  }
  if (current.input !== props || current.ages.size === 0) {
    current.input = props
    current.ages = new Map(props.transits.map(transit => [
      transit.id, Math.max(transit.ageMs, current.ages.get(transit.id) ?? 0),
    ]))
    current.notified = new Set(props.transits.filter(transit => current.notified.has(transit.id)).map(transit => transit.id))
  }

  // ClientSurface.every runs until the returned cancel function is called or
  // the Client instance unmounts (per claude-code ClientSurface types).
  const stop = () => {
    current.timer?.()
    delete current.timer
  }
  if (surface.isMotionReduced) {
    stop()
    return paint(surface, { resting: props.resting, arrow: props.arrow, hideArrow: false, lit: new Map() })
  }

  const flying = () => current.input.transits.some(transit => (current.ages.get(transit.id) ?? 0) < transit.durationMs)
  if (flying() && !current.timer) {
    current.timer = surface.every(FRAME_MS, () => {
      if (surface.isMotionReduced) {
        stop()
        return
      }
      for (const [id, age] of current.ages) current.ages.set(id, age + FRAME_MS)
      if (!flying()) stop()
      if (surface.isWindowFocused) surface.setState({ pulse: current })
    })
  } else if (!flying()) {
    stop()
  }
  if (!surface.state) surface.setState({ pulse: current })
  if (!surface.isWindowFocused && current.frame) return paint(surface, current.frame)

  const frame: Frame = { resting: props.resting, arrow: props.arrow, hideArrow: false, lit: new Map() }
  const arrived: string[] = []
  for (const transit of props.transits) {
    const age = current.ages.get(transit.id) ?? transit.ageMs
    if (age >= transit.durationMs) {
      if (transit.owner && shouldPostArrival(transit.id, surface.isWindowFocused, current.notified)) {
        arrived.push(transit.id)
      }
      continue
    }

    const head = Math.floor((age * transit.length) / transit.durationMs)
    if (transit.owner && transit.dir === 'down' && head < transit.length - 1) frame.hideArrow = true
    const cell = transit.cells.find(candidate => candidate.index === head)
    if (!cell) continue

    const key = `${cell.row}:${cell.column}`
    if ((frame.lit.get(key)?.at ?? -Infinity) <= transit.at) frame.lit.set(key, transit)
  }
  if (arrived.length) surface.post({ arrivals: arrived })
  current.frame = frame

  return paint(surface, frame)
}
