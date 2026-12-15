import type { AgentNode } from '../types'

type TimedNode = AgentNode & { finishedAt?: number }

const FINISHED = new Set<AgentNode['status']>(['completed', 'failed', 'stopped'])

export function finishedLifetime(seconds: unknown): number {
  const milliseconds = typeof seconds === 'number' ? seconds * 1000 : 0
  return Number.isFinite(milliseconds) && milliseconds >= 1000 ? milliseconds : 10_000
}

export function stampFinished(node: TimedNode, now: number | undefined): TimedNode {
  if (FINISHED.has(node.status)) {
    if (node.finishedAt === undefined && now !== undefined) return { ...node, finishedAt: now }
    return node
  }

  if (node.finishedAt === undefined) return node

  const { finishedAt: _, ...active } = node
  return active
}

function pulseTiming(node: TimedNode, ttl: number) {
  if (node.finishedAt === undefined || (node.status !== 'completed' && node.status !== 'failed')) return undefined

  const end = node.finishedAt + ttl
  const window = Math.min(ttl, Math.min(5000, Math.max(2000, ttl * 0.1)))
  const halfPeriod = window / (2 * Math.max(1, Math.round(window / 1000)))
  return { start: end - window, end, halfPeriod }
}

export function expiryDimmed(node: TimedNode, now: number | undefined, ttl: number): boolean {
  const pulse = pulseTiming(node, ttl)
  if (now === undefined || !pulse || now < pulse.start || now >= pulse.end) return false

  return Math.floor((now - pulse.start) / pulse.halfPeriod) % 2 === 1
}

export function expireFinished(nodes: TimedNode[], now: number, ttl: number, flightUntil: number, motion: boolean) {
  const removed: string[] = []
  const remaining = new Map(nodes.map(node => [node.id, node]))
  const children = new Map<string, number>()
  for (const node of nodes) {
    if (node.parentId !== undefined) children.set(node.parentId, (children.get(node.parentId) ?? 0) + 1)
  }

  const isLeaf = (node: TimedNode) => (children.get(node.id) ?? 0) === 0
  const isExpired = (node: TimedNode) => node.finishedAt !== undefined && node.finishedAt + ttl <= now
  if (flightUntil <= now) {
    const leaves = nodes.filter(node => isLeaf(node) && isExpired(node))
    for (const node of leaves) {
      remaining.delete(node.id)
      removed.push(node.id)

      const parent = node.parentId === undefined ? undefined : remaining.get(node.parentId)
      if (parent) {
        children.set(parent.id, (children.get(parent.id) ?? 1) - 1)
        if (isLeaf(parent) && isExpired(parent)) leaves.push(parent)
      }
    }
  }

  let nextAt = Infinity
  for (const node of remaining.values()) {
    if (node.finishedAt !== undefined && isLeaf(node)) {
      nextAt = Math.min(nextAt, Math.max(node.finishedAt + ttl, flightUntil))
    }

    const pulse = motion ? pulseTiming(node, ttl) : undefined
    if (!pulse || now >= pulse.end) continue
    const boundary = now < pulse.start
      ? pulse.start
      : pulse.start + (Math.floor((now - pulse.start) / pulse.halfPeriod) + 1) * pulse.halfPeriod
    nextAt = Math.min(nextAt, boundary, pulse.end)
  }

  return { nodes: removed.length ? [...remaining.values()] : nodes, removed, nextAt }
}

export const DROPPED_ID_LIMIT = 256

export function boundDropped(ids: string[], listed?: ReadonlySet<string>): string[] {
  const kept = listed === undefined ? ids : ids.filter(id => listed.has(id))
  return [...new Set(kept)].slice(-DROPPED_ID_LIMIT)
}
