// Synced recent sessions per person and team (MEP-886).
// Persists session IDs, timestamps, and a monotonic revision only; writes use optimistic
// concurrency control (CAS + retry) so concurrent visits or prunes never clobber each other.
import { readableConversationScope } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Collection } from 'mongodb'

export const MAX_SESSION_RECENTS = 8
const MAX_CAS_ATTEMPTS = 8

export type SessionRecentVisit = {
  sessionId: string
  openedAt: number
}

export type SessionRecentsState = {
  visits: SessionRecentVisit[]
  revision: number
}

export type SessionRecentsDoc = {
  _id: string
  userId: string
  teamId: string
  visits: SessionRecentVisit[]
  revision?: number
  updatedAt: Date
}

export type SessionRecentsCollection = Pick<
  Collection<SessionRecentsDoc>,
  'findOne' | 'insertOne' | 'findOneAndUpdate'
>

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

export function sameSessionVisits(
  a: readonly SessionRecentVisit[],
  b: readonly SessionRecentVisit[],
): boolean {
  return (
    a.length === b.length &&
    a.every((item, at) => b[at]?.sessionId === item.sessionId && b[at].openedAt === item.openedAt)
  )
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000
}

function normalizeDoc(doc: SessionRecentsDoc | null): SessionRecentsState {
  return {
    visits: Array.isArray(doc?.visits) ? mergeSessionVisits(doc.visits, []) : [],
    revision: typeof doc?.revision === 'number' && doc.revision >= 0 ? doc.revision : 0,
  }
}

export async function getStoredSessionRecents(
  userId: string,
  teamId: string,
  col: SessionRecentsCollection = sessionRecents(),
): Promise<SessionRecentsState> {
  const doc = await col.findOne(
    { _id: sessionRecentsDocId(userId, teamId) },
    { projection: { _id: 0, visits: 1, revision: 1 } },
  )

  return normalizeDoc(doc)
}

/**
 * Applies a pure transform to a `(userId, teamId)` recents doc with optimistic concurrency control.
 * If another writer commits between read and write, re-reads the latest document and retries.
 */
async function mutateSessionRecents(
  userId: string,
  teamId: string,
  transform: (current: readonly SessionRecentVisit[]) => SessionRecentVisit[] | null,
  col: SessionRecentsCollection = sessionRecents(),
): Promise<SessionRecentsState> {
  const id = sessionRecentsDocId(userId, teamId)

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const doc = await col.findOne({ _id: id }, { projection: { _id: 1, visits: 1, revision: 1 } })
    const state = normalizeDoc(doc)
    const nextRaw = transform(state.visits)

    if (nextRaw === null) return state
    const nextVisits = mergeSessionVisits(nextRaw, [])
    const now = new Date()

    if (!doc) {
      try {
        await col.insertOne({
          _id: id,
          userId,
          teamId,
          visits: nextVisits,
          revision: 1,
          updatedAt: now,
        })

        return { visits: nextVisits, revision: 1 }
      } catch (error) {
        if (isDuplicateKeyError(error)) continue
        throw error
      }
    }

    const nextRevision = state.revision + 1
    const revisionFilter =
      doc.revision === undefined ? { revision: { $exists: false } } : { revision: doc.revision }
    const updated = await col.findOneAndUpdate(
      { _id: id, ...revisionFilter },
      {
        $set: {
          userId,
          teamId,
          visits: nextVisits,
          revision: nextRevision,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    )

    if (updated) return normalizeDoc(updated)
  }

  throw new AppError(
    409,
    'session_recents_conflict',
    'Recent sessions changed concurrently; please retry',
  )
}

export function recordSessionRecent(
  userId: string,
  teamId: string,
  visit: SessionRecentVisit,
  col?: SessionRecentsCollection,
): Promise<SessionRecentsState> {
  return mutateSessionRecents(
    userId,
    teamId,
    (current) => {
      const merged = mergeSessionVisits(current, [visit])

      return sameSessionVisits(merged, current) ? null : merged
    },
    col,
  )
}

export function importSessionRecents(
  userId: string,
  teamId: string,
  incoming: readonly SessionRecentVisit[],
  pruneIds: readonly string[] = [],
  col?: SessionRecentsCollection,
): Promise<SessionRecentsState> {
  const drop = new Set(pruneIds)

  return mutateSessionRecents(
    userId,
    teamId,
    (current) => {
      const kept = drop.size > 0 ? current.filter((visit) => !drop.has(visit.sessionId)) : current
      const merged = mergeSessionVisits(kept, incoming)

      return sameSessionVisits(merged, current) ? null : merged
    },
    col,
  )
}

export function removeSessionRecents(
  userId: string,
  teamId: string,
  sessionIds: readonly string[],
  col?: SessionRecentsCollection,
): Promise<SessionRecentsState> {
  const drop = new Set(sessionIds)

  if (drop.size === 0) return getStoredSessionRecents(userId, teamId, col)

  return mutateSessionRecents(
    userId,
    teamId,
    (current) => {
      const remaining = current.filter((visit) => !drop.has(visit.sessionId))

      return remaining.length === current.length ? null : remaining
    },
    col,
  )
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
    .find(
      readableConversationScope(
        { sessionId: { $in: unique }, botTopicOf: { $exists: false } },
        userId,
        teamId,
      ),
      { projection: { _id: 0, sessionId: 1 } },
    )
    .toArray()

  return new Set(rows.map((row) => row.sessionId))
}
