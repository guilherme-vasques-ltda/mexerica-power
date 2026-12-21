// The line around a reserved Bot (MEP-1574, slice 9). A Bot its owner reserved is read, messaged,
// reparented, stopped or joined by no other Bot. What hangs below it (its sub-agents, however deep)
// and every chat it is a member of belong to the same boundary. People, the apps and the owner's own
// screens are not Bots, so they pass an `observer` of null and see everything they already may.
//
// This is a boundary between Bots over Mexerica's own surfaces, not an operating-system sandbox: an
// agent that holds a shell or network of its own can reach whatever its computer and token reach.
// The reserved Bot is therefore denied those routes (see tools.ts), and no promise is made about
// what another Bot's own shell can do (see the Bots manual).
import { agentConversations } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'

const MAX_DEPTH = 24
const MAX_TREE = 20_000

type Row = Pick<
  AgentConversation,
  'sessionId' | 'parentSessionId' | 'reservedFromBots' | 'kind' | 'agentSessionIds'
>

const PROJECTION = {
  sessionId: 1,
  parentSessionId: 1,
  reservedFromBots: 1,
  kind: 1,
  agentSessionIds: 1,
} as const

export const isReserved = (conversation: { reservedFromBots?: unknown } | null | undefined) =>
  conversation?.reservedFromBots === true

async function row(sessionId: string): Promise<Row | null> {
  if (!sessionId) return null

  return agentConversations().findOne({ sessionId }, { projection: PROJECTION })
}

/** Stands for a boundary that could not be walked to its end: it equals no real Bot and no other session's. */
export const unprovableRoot = (sessionId: string) => `unprovable:${sessionId}`

export const isUnprovableRoot = (root: string | null | undefined): boolean =>
  typeof root === 'string' && root.startsWith('unprovable:')

async function locate(
  sessionId: string,
): Promise<{ root: string | null; depth: number; exhausted: boolean }> {
  const seen = new Set<string>()
  let current = await row(sessionId)
  let depth = 0

  for (; current && depth < MAX_DEPTH; depth++) {
    if (seen.has(current.sessionId)) return { root: null, depth, exhausted: false }
    seen.add(current.sessionId)
    if (isReserved(current)) return { root: current.sessionId, depth, exhausted: false }
    if (current.kind === 'channel' && current.agentSessionIds?.length) {
      const member = await agentConversations().findOne(
        { sessionId: { $in: current.agentSessionIds }, reservedFromBots: true },
        { projection: { sessionId: 1 } },
      )

      if (member) return { root: member.sessionId, depth, exhausted: false }
    }
    current = current.parentSessionId ? await row(current.parentSessionId) : null
  }

  return { root: null, depth, exhausted: Boolean(current) }
}

/**
 * The reserved Bot whose boundary this session is inside (itself, a sub-agent below it at any
 * depth, or a chat that has it as a member), or null for a session in no reserved boundary. A chain
 * too deep to walk to its end is answered as a boundary of its own (`unprovableRoot`), never as none.
 */
export async function reservedRootOf(sessionId: string): Promise<string | null> {
  const { root, exhausted } = await locate(sessionId)

  return exhausted ? unprovableRoot(sessionId) : root
}

/**
 * Before a sub-agent is made below `sessionId`: refuses when it sits in a boundary (or one that cannot
 * be walked) and the new one would be deeper than the boundary can be checked.
 */
export async function assertRoomBelow(sessionId: string): Promise<void> {
  const { root, depth, exhausted } = await locate(sessionId)

  if (exhausted || (root !== null && depth + 1 >= MAX_DEPTH))
    throw new Error('A Task this deep inside a reserved Bot cannot start another one.')
}

/**
 * Whether `observer` (an agent's own session; null for a person or an app) may reach `target`.
 * An unknown agent session passes '' and reaches nothing inside a boundary.
 */
export async function observerMayReach(observer: string | null, target: string): Promise<boolean> {
  if (observer === null) return true
  const root = await reservedRootOf(target)

  if (!root) return true

  return (await reservedRootOf(observer)) === root
}

/** Whether two sessions sit in the same boundary, or both in none: the bar for acting on another thread. */
export async function sameBoundary(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([reservedRootOf(a), reservedRootOf(b)])

  return first === second
}

/** Each reserved Bot of a team with every session inside its boundary, archived work included. */
export async function reservedBoundaries(teamId: string): Promise<Map<string, Set<string>>> {
  const found = await agentConversations()
    .find({ teamId, reservedFromBots: true }, { projection: { sessionId: 1 } })
    .toArray()
  const boundaries = new Map<string, Set<string>>()

  for (const bot of found) {
    const inside = new Set<string>()
    let frontier = [bot.sessionId]

    while (frontier.length > 0 && inside.size < MAX_TREE) {
      const next = await agentConversations()
        .find(
          {
            teamId,
            $or: [{ parentSessionId: { $in: frontier } }, { agentSessionIds: { $in: frontier } }],
          },
          { projection: { sessionId: 1 }, limit: MAX_TREE },
        )
        .toArray()

      frontier = []
      for (const child of next) {
        if (child.sessionId === bot.sessionId || inside.has(child.sessionId)) continue
        inside.add(child.sessionId)
        frontier.push(child.sessionId)
      }
    }
    boundaries.set(bot.sessionId, inside)
  }

  return boundaries
}

export type ReservedView = {
  /** Sub-agents and chats inside a boundary the observer is not in: left out of every listing. */
  hide: string[]
  /** The reserved Bots the observer is not: shown only as a stub, and never matched by a text search. */
  roots: string[]
}

export async function reservedViewFor(teamId: string, observer: string): Promise<ReservedView> {
  const boundaries = await reservedBoundaries(teamId)

  if (boundaries.size === 0) return { hide: [], roots: [] }
  const own = await reservedRootOf(observer)
  const hide: string[] = []
  const roots: string[] = []

  for (const [root, inside] of boundaries) {
    if (root === own) continue
    roots.push(root)
    hide.push(...inside)
  }

  return { hide, roots }
}
