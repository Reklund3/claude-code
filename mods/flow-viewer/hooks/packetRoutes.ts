import type { UiFaultInput } from 'claude-code'
import type { AgentNode } from '../types'

export const CARD_ROWS = 5
export const LANE = 2           // lane width per nesting level
export const PAD = 0            // columns between the arrow and the card edge
export const ARROW = LANE - 1 - PAD
export const PACKET_FRAME_MS = 50
export const PACKET_MAX_MS = 1500

export type PacketCell = { gutter: string; row: number; column: number }

export type PacketRoute = {
  id: string
  node: AgentNode
  dir: 'down' | 'up'
  at: number
  seq?: number
  durationMs: number
  cells: PacketCell[]
}

export type PacketTransit = {
  id: string
  dir: PacketRoute['dir']
  at: number
  ageMs: number
  durationMs: number
  length: number
  color: string
  owner: boolean
  cells: { index: number; row: number; column: number }[]
}

export function nodeTree(nodes: AgentNode[]) {
  const ids = new Set(nodes.map(node => node.id))
  const children = new Map<string, AgentNode[]>()
  const topLevel: AgentNode[] = []
  for (const node of nodes) {
    if (node.parentId === undefined || !ids.has(node.parentId)) {
      topLevel.push(node)
      continue
    }

    const siblings = children.get(node.parentId) ?? []
    siblings.push(node)
    children.set(node.parentId, siblings)
  }

  return { topLevel, children }
}

export function subtreeSize(node: AgentNode, children: Map<string, AgentNode[]>): number {
  return 1 + (children.get(node.id) ?? []).reduce((total, child) => total + subtreeSize(child, children), 0)
}

export function packetRoutes(topLevel: AgentNode[], children: Map<string, AgentNode[]>): PacketRoute[] {
  const routes: PacketRoute[] = []
  const visit = (siblings: AgentNode[]) => {
    const preceding: PacketCell[] = []
    for (const node of siblings) {
      const message = node.message
      if (message?.at !== undefined) {
        const { at, dir, seq } = message
        const cells = [
          ...preceding,
          { gutter: node.id, row: 0, column: 0 },
          ...Array.from({ length: ARROW + 1 }, (_, column) => ({ gutter: node.id, row: 1, column })),
        ]
        if (dir === 'up') cells.reverse()
        routes.push({
          id: seq === undefined ? `${node.id}:${dir}:${at}` : `${node.id}:${dir}:${at}:${seq}`,
          node,
          dir,
          at,
          ...(seq === undefined ? {} : { seq }),
          cells,
          durationMs: Math.min(PACKET_MAX_MS, cells.length * PACKET_FRAME_MS),
        })
      }

      for (let row = 0; row < CARD_ROWS * subtreeSize(node, children); row++) {
        preceding.push({ gutter: node.id, row, column: 0 })
      }
      visit(children.get(node.id) ?? [])
    }
  }

  visit(topLevel)
  return routes
}

export function createRouteCache() {
  let lastKey: string | undefined
  let lastRoutes: PacketRoute[] = []

  return function cachedRoutes(
    nodes: readonly AgentNode[],
    topLevel: AgentNode[],
    children: Map<string, AgentNode[]>,
  ): PacketRoute[] {
    let key = ''
    for (const node of nodes) {
      const m = node.message
      key += `${node.id}\0${node.parentId ?? ''}\0${node.type}\0${m?.dir ?? ''}\0${m?.at ?? ''}\0${m?.seq ?? ''}\n`
    }
    if (key === lastKey) return lastRoutes
    lastKey = key
    lastRoutes = packetRoutes(topLevel, children)
    return lastRoutes
  }
}

export function isPulseFault(e: Pick<UiFaultInput, 'requestId' | 'component' | 'element' | 'module'>, pane: string): boolean {
  return e.requestId === pane && e.component === 'Pane' && e.element.startsWith('pulse-') && e.module.endsWith('pulse.tsx')
}

export function overlayClock(packetFaulted: boolean, hasClient: boolean, now: number | undefined): number | undefined {
  return !packetFaulted && hasClient ? now : undefined
}

export function packetOverlays(routes: PacketRoute[], now: number | undefined, color: (type: string) => string) {
  const overlays = new Map<string, PacketTransit[]>()
  if (now === undefined) return overlays

  for (const route of routes) {
    const ageMs = Math.max(0, now - route.at)
    if (ageMs >= route.durationMs) continue

    const byGutter = new Map<string, PacketTransit['cells']>()
    for (const [index, cell] of route.cells.entries()) {
      const cells = byGutter.get(cell.gutter) ?? []
      cells.push({ index, row: cell.row, column: cell.column })
      byGutter.set(cell.gutter, cells)
    }
    for (const [gutter, cells] of byGutter) {
      const transits = overlays.get(gutter) ?? []
      transits.push({
        id: route.id,
        dir: route.dir,
        at: route.at,
        ageMs,
        durationMs: route.durationMs,
        length: route.cells.length,
        color: color(route.node.type),
        owner: route.node.id === gutter,
        cells,
      })
      overlays.set(gutter, transits)
    }
  }

  return overlays
}
