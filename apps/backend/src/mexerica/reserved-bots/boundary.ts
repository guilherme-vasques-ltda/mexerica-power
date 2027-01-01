// The line around a reserved Bot (MEP-1574, slice 9). A Bot its owner reserved is read, messaged,
// reparented, stopped or joined by no other Bot. What hangs below it (its sub-agents, however deep)
// and every chat it is a member of belong to the same boundary. People, the apps and the owner's own
// screens are not Bots, so they pass an `observer` of null and see everything they already may.
//
// This is a boundary between Bots over Mexerica's own surfaces, not an operating-system sandbox: an
// agent that holds a shell or network of its own can reach whatever its computer and token reach.
// The reserved Bot is therefore denied those routes (see tools.ts), and no promise is made about
// what another Bot's own shell can do (see the Bots manual).
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { teams } from '@/lib/identity/shared'
import {
  hiddenProjectBots,
  insideProjectWall,
  projectBotOfSession,
  projectLine,
} from '@/mexerica/projects/bot-wall'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** The line around a project's own Bot (MEP-1974), asked here with the rest of the boundary. */
export { hiddenProjectBots, insideProjectWall, projectBotOfSession, projectLine }

const MAX_DEPTH = 24

type Row = Pick<
  AgentConversation,
  | 'sessionId'
  | 'teamId'
  | 'parentSessionId'
  | 'botTopicOf'
  | 'reservedFromBots'
  | 'reservedMemberId'
  | 'kind'
  | 'agentSessionIds'
>

const PROJECTION = {
  sessionId: 1,
  teamId: 1,
  parentSessionId: 1,
  botTopicOf: 1,
  reservedFromBots: 1,
  reservedMemberId: 1,
  kind: 1,
  agentSessionIds: 1,
} as const

export const isReserved = (conversation: { reservedFromBots?: unknown } | null | undefined) =>
  conversation?.reservedFromBots === true

async function row(sessionId: string): Promise<Row | null> {
  if (!sessionId) return null

  return agentConversations().findOne({ sessionId }, { projection: PROJECTION })
}

/** The teams a person is in: where an agent whose credential names no team may act for them. */
export async function teamsOf(userId: string): Promise<string[]> {
  if (!ObjectId.isValid(userId)) return []
  const mine = await teams()
    .find({ 'members.userId': new ObjectId(userId) }, { projection: { _id: 1 } })
    .toArray()

  return mine.map((team) => team._id.toHexString())
}

/** Whether any of these teams has a reserved Bot, or a conversation kept in the boundary of one. */
async function hasBoundaries(teamIds: string[]): Promise<boolean> {
  if (teamIds.length === 0) return false
  const teamId = { $in: teamIds }

  return (
    (await agentConversations().findOne(
      {
        $or: [
          { teamId, reservedFromBots: true },
          { teamId, reservedMemberId: { $exists: true } },
        ],
      },
      { projection: { _id: 1 } },
    )) !== null
  )
}

/**
 * The reserved Bot a conversation is still kept with after leaving it, because what was said there
 * stays. It ends when the owner releases the Bot; a Bot that no longer exists cannot have been released.
 */
async function keptWith(conversation: Row): Promise<string | null> {
  const botId = conversation.reservedMemberId

  if (!botId) return null
  const bot = await row(botId)

  return !bot || isReserved(bot) ? botId : null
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

  // A team with no reserved Bot has no boundary to look for, however deep its Tasks go.
  if (current?.teamId && !(await hasBoundaries([current.teamId])))
    return { root: null, depth, exhausted: false }

  for (; current && depth < MAX_DEPTH; depth++) {
    if (seen.has(current.sessionId)) return { root: null, depth, exhausted: false }
    seen.add(current.sessionId)
    if (isReserved(current)) return { root: current.sessionId, depth, exhausted: false }
    const kept = await keptWith(current)

    if (kept) return { root: kept, depth, exhausted: false }
    if (current.kind === 'channel' && current.agentSessionIds?.length) {
      const member = await agentConversations().findOne(
        { sessionId: { $in: current.agentSessionIds }, reservedFromBots: true },
        { projection: { sessionId: 1 } },
      )

      if (member) return { root: member.sessionId, depth, exhausted: false }
    }
    const above = current.parentSessionId ?? current.botTopicOf

    current = above ? await row(above) : null
  }

  return { root: null, depth, exhausted: Boolean(current) }
}

/**
 * The reserved Bot whose boundary this session is inside (itself, a topic or sub-agent below it at
 * any depth, a chat that has it as a member, or one of these after it left), or null for a session in
 * no reserved boundary. A chain too deep to walk to its end is answered as a boundary of its own
 * (`unprovableRoot`), never as none.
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
    throw new Error('A job this deep inside a reserved Bot cannot start another one.')
}

/**
 * Whether `observer` (an agent's own session; null for a person or an app) may reach `target`.
 * An unknown agent session passes '' and reaches nothing inside a boundary. Pass `reading: false` where
 * the caller changes `target`: Berga only reads a project's work (MEP-1974).
 */
export async function observerMayReach(
  observer: string | null,
  target: string,
  { reading = true } = {},
): Promise<boolean> {
  if (observer === null || observer === target) return true
  if (!(await insideProjectWall(observer, target, { reading }))) return false
  const root = await reservedRootOf(target)

  if (!root) return true

  return (await reservedRootOf(observer)) === root
}

/**
 * Whether two sessions sit in the same boundary, or both in none: the bar for `a` acting on `b`. The
 * line around a project's own Bot is part of it, seen from `a`; `reading` when `a` only follows `b`.
 */
export async function sameBoundary(
  a: string,
  b: string,
  { reading = false } = {},
): Promise<boolean> {
  if (a === b) return true
  if (!(await insideProjectWall(a, b, { reading }))) return false
  const [first, second] = await Promise.all([reservedRootOf(a), reservedRootOf(b)])

  return first === second
}

/**
 * Each reserved Bot of a team with every session inside its boundary, archived work and what it left
 * behind included.
 */
export async function reservedBoundaries(teamId: string): Promise<Map<string, Set<string>>> {
  const [bots, kept] = await Promise.all([
    agentConversations()
      .find({ teamId, reservedFromBots: true }, { projection: { sessionId: 1 } })
      .toArray(),
    agentConversations()
      .find({ teamId, reservedMemberId: { $exists: true } }, { projection: PROJECTION })
      .toArray(),
  ])
  const boundaries = new Map(bots.map((bot) => [bot.sessionId, new Set<string>()]))

  for (const conversation of kept) {
    const root = boundaries.has(conversation.reservedMemberId ?? '')
      ? conversation.reservedMemberId
      : await keptWith(conversation)

    if (root) boundaries.set(root, (boundaries.get(root) ?? new Set()).add(conversation.sessionId))
  }

  for (const [root, inside] of boundaries) {
    let frontier = [root, ...inside]

    while (frontier.length > 0) {
      const below = { $in: frontier }
      const next = await agentConversations()
        .find(
          {
            teamId,
            $or: [{ parentSessionId: below }, { botTopicOf: below }, { agentSessionIds: below }],
          },
          { projection: { sessionId: 1 } },
        )
        .toArray()

      frontier = next
        .map((child) => child.sessionId)
        .filter((child) => child !== root && !inside.has(child))
      for (const child of frontier) inside.add(child)
    }
  }

  return boundaries
}

/**
 * The reserved Bot a conversation stays with when it is moved below `parentSessionId` (null: below
 * nothing): the one whose boundary it is in and would leave. Undefined when it leaves none.
 */
export async function boundaryLeft(
  conversation: { sessionId: string; teamId?: string },
  parentSessionId: string | null,
): Promise<string | undefined> {
  const { sessionId, teamId } = conversation
  let from = await reservedRootOf(sessionId)

  if (isUnprovableRoot(from) && teamId)
    from =
      [...(await reservedBoundaries(teamId))].find(([, inside]) => inside.has(sessionId))?.[0] ??
      null
  if (!from || from === sessionId) return undefined

  return parentSessionId && (await reservedRootOf(parentSessionId)) === from ? undefined : from
}

export type ReservedView = {
  /** Sub-agents and chats inside a boundary the observer is not in: left out of every listing. */
  hide: string[]
  /** The reserved Bots the observer is not: shown only as a stub, and never matched by a text search. */
  roots: string[]
}

/** What an agent working in `teams` may not reach there. One read where no Bot is reserved. */
export async function reservedViewFor(
  teams: string | string[],
  observer: string,
): Promise<ReservedView> {
  const teamIds = [teams].flat()

  if (!(await hasBoundaries(teamIds))) return { hide: [], roots: [] }
  const boundaries = new Map(
    (await Promise.all(teamIds.map(reservedBoundaries))).flatMap((team) => [...team]),
  )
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
