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
type CountdownPorts = UsagePorts & { after: Dollar['clock']['after'] }

const ANGLES = [0, 180, -56, 62] as const
const MINUTE_MS = 60_000
const SHIP_COLUMNS = 7
const COUNTDOWN_SEPARATOR = ' · '
const MIN_COUNTDOWN = '5h reset 1m'
const ISO_INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})$/

export type UsageDraw = { generation: number; now: () => Promise<number | undefined> }

export function parseReset(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = ISO_INSTANT.exec(value)
  if (!match) return undefined
  const [, minute = '', seconds = '00', fraction = '', offset = ''] = match
  const parsed = Date.parse(`${minute}:${seconds}.${fraction.padEnd(3, '0').slice(0, 3)}${offset}`)
  return Number.isFinite(parsed) ? parsed : undefined
}

function sameUsage(a: Usage | undefined, b: Usage | undefined) {
  return a?.kind === b?.kind && a?.percent === b?.percent
}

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
  let fiveHourReset: number | undefined
  let snapshotRevision = 0
  let paneGeneration = 0
  let countdownWake: { at: number; timer: Timer } | undefined
  let impact: Impact | undefined
  let elapsed = 0
  let angleIndex = 0
  let revision = 0
  let frames: Timer | undefined
  let still: ImageSource | undefined
  let animated: { elapsed: number; source: ImageSource } | undefined
  const surfaces = new Map<RenderSurface, boolean>()
  const faulted = new Set<RenderSurface>()

  function cancelWake() {
    countdownWake?.timer.cancel()
    countdownWake = undefined
  }

  function close() {
    paneGeneration += 1
    cancelWake()
    stopFrames()
  }

  function updateReset(limits: SessionRateLimit[]): boolean {
    const next = parseReset(limits.find(limit => limit.kind === 'five_hour')?.resetsAt)
    if (next === fiveHourReset) return false

    fiveHourReset = next
    cancelWake()
    return true
  }

  function armWake(ports: CountdownPorts, at: number, now: number) {
    cancelWake()
    let timer: Timer
    try {
      timer = ports.after(at - now, () => {
        if (countdownWake?.timer !== timer) return

        countdownWake = undefined
        ports.invalidate()
      })
    } catch {
      return
    }
    countdownWake = { at, timer }
  }

  function countdown(ports: CountdownPorts, now: number | undefined, generation: number, mayArm: boolean): string | undefined {
    const reset = fiveHourReset
    const live = generation === paneGeneration
    if (reset === undefined || !current || now === undefined || now >= reset) {
      if (live) cancelWake()
      return undefined
    }

    const minutes = Math.ceil((reset - now) / MINUTE_MS)
    const nextMinute = reset - (minutes - 1) * MINUTE_MS
    if (live && mayArm && countdownWake?.at !== nextMinute) armWake(ports, nextMinute, now)

    const hours = Math.floor(minutes / 60)
    return `5h reset ${hours ? `${hours}h ${minutes % 60}` : minutes}m`
  }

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
    if (sameUsage(current, next)) return

    const previous = current
    const change = ++revision
    current = next
    if (previous?.percent !== next?.percent) still = undefined
    animated = undefined
    impact = undefined
    stopFrames()
    if (!next) close()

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

  async function refresh(ports: UsagePorts, limits: SessionRateLimit[], mayAnimate: boolean) {
    const resetChanged = updateReset(limits)
    const next = selectedUsage(limits)
    if (resetChanged && current && sameUsage(current, next)) ports.invalidate()
    await apply(ports, next, mayAnimate)
  }

  async function measure(ports: UsagePorts, e: Parameters<Hook<'session.measure'>>[1]) {
    snapshotRevision += 1
    await refresh(ports, e.rateLimits, true)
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
    const before = ++snapshotRevision
    const usage = await readOptional(() => ports.usage())
    if (snapshotRevision !== before || !usage) return

    await refresh(ports, usage.rateLimits, false)
  }

  async function render(ports: CountdownPorts, e: RenderInput<'Pane'>, draw: UsageDraw) {
    if (!current) return null
    const now = fiveHourReset === undefined ? undefined : await readOptional(() => draw.now())
    if (!current) return null

    const label = `${current.kind === 'five_hour' ? '5h' : 'Week'} ${current.percent}%`
    const withShip = e.surface === 'terminal' || e.surface === 'desktop'
    const room = e.props.bodyColumns - label.length - COUNTDOWN_SEPARATOR.length - (withShip ? SHIP_COLUMNS : 0)
    const reset = countdown(ports, now, draw.generation, MIN_COUNTDOWN.length <= room)
    const showReset = reset !== undefined && reset.length <= room
    if (e.surface !== 'terminal' && e.surface !== 'desktop') {
      const { Box, Text } = ports.resolve(e)
      return (
        <Box key="usage-header" justifyContent="flex-end" flexDirection="row">
          <Text dimColor>{label}</Text>
          {showReset ? <Text dimColor>{COUNTDOWN_SEPARATOR}{reset}</Text> : null}
        </Box>
      )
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
        {showReset ? <Text dimColor>{COUNTDOWN_SEPARATOR}{reset}</Text> : null}
        <Image key="usage-ship" source={picture} columns={SHIP_COLUMNS} rows={2} alt=" " />
      </Box>
    )
  }

  return { seed, render, measure, message, fault, close, generation: () => paneGeneration }
}
