import type { Hook, ImageSource, RenderInput, RenderSurface, SessionRateLimit, Timer } from 'claude-code'
import { IMPACT_MS, shipImage } from './usage-ship'
import type { Impact } from './usage-ship'

type Dollar = Parameters<Hook<'session.start'>>[0]
export type UsagePorts = {
  now: Dollar['clock']['now']
  every: Dollar['clock']['every']
  invalidate: () => void
  usage: Dollar['session']['usage']
  resolve: Dollar['ui']['resolve']
}
type Usage = { kind: 'five_hour' | 'seven_day'; percent: number }

const ANGLES = [0, 180, -56, 62] as const

function selectedUsage(limits: SessionRateLimit[]): Usage | undefined {
  let selected: Usage | undefined
  for (const { kind, percentUsed } of limits) {
    if ((kind !== 'five_hour' && kind !== 'seven_day') || !Number.isFinite(percentUsed)) continue
    if (!selected || percentUsed > selected.percent || (percentUsed === selected.percent && kind === 'five_hour')) {
      selected = { kind, percent: percentUsed }
    }
  }
  return selected
}

async function readOptional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch {
    return undefined
  }
}

export function createUsage(motion: boolean, pane: string) {
  let current: Usage | undefined
  let impact: Impact | undefined
  let elapsed = 0
  let angleIndex = 0
  let revision = 0
  let frames: Timer | undefined
  let still: ImageSource | undefined
  let animated: { elapsed: number; source: ImageSource } | undefined
  const surfaces = new Map<RenderSurface, boolean>()
  const faulted = new Set<RenderSurface>()

  function stopFrames() {
    frames?.cancel()
    frames = undefined
  }

  function startFrames(ports: UsagePorts) {
    if (frames || !impact || !Array.from(surfaces.values()).some(allowed => allowed)) return

    // Desktop Image can change on a redraw. The same path works on terminal
    // surfaces whose Image renderer draws its alt, without sending pixel IO.
    frames = ports.every(100, async () => {
      const active = impact
      const now = await readOptional(() => ports.now())
      if (!active || active !== impact) return
      elapsed = now === undefined ? IMPACT_MS : Math.max(0, now - active.at)
      if (elapsed >= IMPACT_MS) {
        impact = undefined
        animated = undefined
        stopFrames()
      }
      ports.invalidate()
    })
  }

  async function apply(ports: UsagePorts, next: Usage | undefined, mayAnimate: boolean) {
    if (current?.kind === next?.kind && current?.percent === next?.percent) return

    const previous = current
    const change = ++revision
    current = next
    if (previous?.percent !== next?.percent) still = undefined
    animated = undefined
    impact = undefined
    stopFrames()

    if (motion && mayAnimate && previous && next && next.percent > previous.percent) {
      const at = await readOptional(() => ports.now())
      if (change !== revision) return
      if (at !== undefined) {
        impact = { from: previous.percent, to: next.percent, at, angle: ANGLES[angleIndex]! }
        angleIndex = (angleIndex + 1) % ANGLES.length
        elapsed = 0
        startFrames(ports)
      }
    }
    ports.invalidate()
  }

  async function measure(ports: UsagePorts, e: Parameters<Hook<'session.measure'>>[1]) {
    revision += 1
    await apply(ports, selectedUsage(e.rateLimits), true)
  }

  async function message(ports: UsagePorts, e: Parameters<Hook<'ui.message'>>[1]) {
    const { data, surface } = e
    if (e.requestId === pane && !faulted.has(surface) && data && typeof data === 'object'
      && 'mayAnimate' in data && typeof data.mayAnimate === 'boolean') {
      const previous = surfaces.get(surface)
      surfaces.set(surface, data.mayAnimate)
      if (!Array.from(surfaces.values()).some(allowed => allowed)) stopFrames()
      if (data.mayAnimate && impact) {
        const active = impact
        const now = await readOptional(() => ports.now())
        if (active === impact) elapsed = now === undefined ? IMPACT_MS : Math.max(0, now - active.at)
        startFrames(ports)
      }
      if (previous !== data.mayAnimate && impact) ports.invalidate()
    }
  }

  function fault(ports: UsagePorts, e: Parameters<Hook<'ui.fault'>>[1]) {
    if (e.requestId === pane) {
      faulted.add(e.surface)
      surfaces.delete(e.surface)
      if (!Array.from(surfaces.values()).some(allowed => allowed)) stopFrames()
      ports.invalidate()
    }
  }

  async function seed(ports: UsagePorts) {
    const before = revision
    const usage = await readOptional(() => ports.usage())
    if (revision === before && usage) await apply(ports, selectedUsage(usage.rateLimits), false)
  }

  function render(ports: UsagePorts, e: RenderInput<'Pane'>) {
    if (!current) return null

    const label = `${current.kind === 'five_hour' ? '5h' : 'Week'} ${current.percent}%`
    if (e.surface !== 'terminal' && e.surface !== 'desktop') {
      const { Box, Text } = ports.resolve(e)
      return <Box key="usage-header" justifyContent="flex-end" flexDirection="row"><Text dimColor>{label}</Text></Box>
    }

    const { Box, Text, Image, Client } = ports.resolve(e)
    let picture: ImageSource
    if (impact && elapsed < IMPACT_MS && surfaces.get(e.surface) === true) {
      if (animated?.elapsed !== elapsed) animated = { elapsed, source: shipImage(current.percent, elapsed, impact) }
      picture = animated.source
    } else {
      picture = still ??= shipImage(current.percent, 0)
    }

    return (
      <Box key="usage-header" flexDirection="row" justifyContent="flex-end" alignItems="center">
        {motion && !faulted.has(e.surface)
          ? <Client key="usage-motion" module="./usage-motion.tsx" width={label.length} height={1} props={label} />
          : <Text dimColor>{label}</Text>}
        <Image key="usage-ship" source={picture} columns={7} rows={2} alt=" " />
      </Box>
    )
  }

  return { seed, render, measure, message, fault }
}
