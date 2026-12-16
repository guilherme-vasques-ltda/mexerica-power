// Synced recent sessions per person and team (MEP-886).
// Persists session IDs and timestamps only; read access is always rechecked against
// `agent_conversations` before returning or recording entries.
import { readableConversationScope } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export const MAX_SESSION_RECENTS = 8

export type SessionRecentVisit = {
  sessionId: string
  openedAt: number
}

export type SessionRecentsDoc = {
  _id: string
  userId: string
  teamId: string
  visits: SessionRecentVisit[]
  updatedAt: Date
}

export const sessionRecents = (): Collection<SessionRecentsDoc> =>
  db().collection<SessionRecentsDoc>('mexerica_session_recents')

export function sessionRecentsDocId(userId: string, teamId: string): string {
  return `${userId}:${teamId}`
}

export async function setupSessionRecentsIndexes(): Promise<void> {
  await Promise.all([
    sessionRecents().createIndex({ userId: 1 }),
    sessionRecents().createIndex({ teamId: 1 }),
  ])
}

/**
 * Combines two visit lists: keeps each session once with its newest `openedAt`,
 * orders newest first, and caps the result at `limit`.
 */
export function mergeSessionVisits(
  existing: readonly SessionRecentVisit[],
  incoming: readonly SessionRecentVisit[],
  limit = MAX_SESSION_RECENTS,
): SessionRecentVisit[] {
  const byId = new Map<string, number>()

  for (const visit of [...existing, ...incoming]) {
    if (!visit.sessionId || !Number.isFinite(visit.openedAt)) continue
    const prev = byId.get(visit.sessionId)

    if (prev === undefined || visit.openedAt > prev) {
      byId.set(visit.sessionId, Math.trunc(visit.openedAt))
    }
  }

  return [...byId.entries()]
    .map(([sessionId, openedAt]) => ({ sessionId, openedAt }))
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, limit)
}

export async function getStoredSessionRecents(
  userId: string,
  teamId: string,
): Promise<SessionRecentVisit[]> {
  const doc = await sessionRecents().findOne(
    { _id: sessionRecentsDocId(userId, teamId) },
    { projection: { _id: 0, visits: 1 } },
  )

  return Array.isArray(doc?.visits) ? mergeSessionVisits(doc.visits, []) : []
}

export async function replaceStoredSessionRecents(
  userId: string,
  teamId: string,
  visits: readonly SessionRecentVisit[],
): Promise<SessionRecentVisit[]> {
  const normalized = mergeSessionVisits(visits, [])

  await sessionRecents().updateOne(
    { _id: sessionRecentsDocId(userId, teamId) },
    {
      $set: {
        userId,
        teamId,
        visits: normalized,
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  )

  return normalized
}

export async function recordSessionRecent(
  userId: string,
  teamId: string,
  visit: SessionRecentVisit,
): Promise<SessionRecentVisit[]> {
  const current = await getStoredSessionRecents(userId, teamId)
  const merged = mergeSessionVisits(current, [visit])

  return replaceStoredSessionRecents(userId, teamId, merged)
}

export async function removeSessionRecents(
  userId: string,
  teamId: string,
  sessionIds: readonly string[],
): Promise<SessionRecentVisit[]> {
  const drop = new Set(sessionIds)
  const current = await getStoredSessionRecents(userId, teamId)
  const remaining = current.filter((visit) => !drop.has(visit.sessionId))

  if (remaining.length === current.length) return current

  return replaceStoredSessionRecents(userId, teamId, remaining)
}

/**
 * Returns the subset of `sessionIds` that `userId` is currently allowed to read in `teamId`.
 * Enforces team scope, private/participant access, and excludes external/other users' bots.
 */
export async function readableSessionIds(
  userId: string,
  teamId: string,
  sessionIds: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(sessionIds.filter(Boolean))]

  if (unique.length === 0) return new Set()
  const rows = await agentConversations()
    .find(readableConversationScope({ sessionId: { $in: unique } }, userId, teamId), {
      projection: { _id: 0, sessionId: 1 },
    })
    .toArray()

  return new Set(rows.map((row) => row.sessionId))
}
