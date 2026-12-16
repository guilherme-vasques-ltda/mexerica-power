import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'

import { createSessionRecentsRoutes } from './routes'
import {
  MAX_SESSION_RECENTS,
  getStoredSessionRecents,
  importSessionRecents,
  mergeSessionVisits,
  recordSessionRecent,
  removeSessionRecents,
  sessionRecentsDocId,
} from './store'

import type { SessionRecentsCollection, SessionRecentsDoc, SessionRecentVisit } from './store'
import type { AuthVariables } from '@/middleware/auth'

const TEAM_A = '507f1f77bcf86cd799439011'
const TEAM_B = '507f1f77bcf86cd799439022'

let currentUserId = 'user-a'
let currentAgentRun: AuthVariables['agentRun']
let currentCliToken: AuthVariables['cliToken']
let nowMs = 1_700_000_000_000

const memberships = new Set<string>()
const readableByScope = new Map<string, Set<string>>()
const docs = new Map<string, SessionRecentsDoc>()
let onFindOneHook: (() => Promise<void>) | undefined

const scopeKey = (userId: string, teamId: string) => `${userId}:${teamId}`

/** In-memory Mongo-compatible collection enforcing unique `_id` and CAS revision filters. */
const memoryCollection: SessionRecentsCollection = {
  findOne: (async (filter: { _id: string }) => {
    if (onFindOneHook) await onFindOneHook()
    const doc = docs.get(filter._id)

    return doc ? structuredClone(doc) : null
  }) as SessionRecentsCollection['findOne'],
  insertOne: ((doc: SessionRecentsDoc) => {
    if (docs.has(doc._id)) {
      return Promise.reject(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }))
    }
    docs.set(doc._id, structuredClone(doc))

    return Promise.resolve({ acknowledged: true, insertedId: doc._id })
  }) as SessionRecentsCollection['insertOne'],
  findOneAndUpdate: ((
    filter: { _id: string; revision?: number | { $exists: boolean } },
    update: { $set: Partial<SessionRecentsDoc> },
  ) => {
    const current = docs.get(filter._id)

    if (!current) return Promise.resolve(null)
    if (typeof filter.revision === 'number' && current.revision !== filter.revision) {
      return Promise.resolve(null)
    }
    if (
      typeof filter.revision === 'object' &&
      !filter.revision.$exists &&
      current.revision !== undefined
    ) {
      return Promise.resolve(null)
    }
    const next: SessionRecentsDoc = { ...current, ...update.$set }

    docs.set(filter._id, structuredClone(next))

    return Promise.resolve(structuredClone(next))
  }) as SessionRecentsCollection['findOneAndUpdate'],
}

function seedVisits(userId: string, teamId: string, visits: SessionRecentVisit[], revision = 1) {
  const id = sessionRecentsDocId(userId, teamId)

  docs.set(id, {
    _id: id,
    userId,
    teamId,
    visits: structuredClone(visits),
    revision,
    updatedAt: new Date(nowMs),
  })
}

function allowRead(userId: string, teamId: string, ...sessionIds: string[]) {
  const key = scopeKey(userId, teamId)
  const set = readableByScope.get(key) ?? new Set<string>()

  for (const id of sessionIds) set.add(id)
  readableByScope.set(key, set)
}

function revokeRead(userId: string, teamId: string, sessionId: string) {
  readableByScope.get(scopeKey(userId, teamId))?.delete(sessionId)
}

function buildApp() {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('userId', currentUserId)
    if (currentAgentRun) c.set('agentRun', currentAgentRun)
    if (currentCliToken) c.set('cliToken', currentCliToken)
    await next()
  })
  app.route(
    '/',
    createSessionRecentsRoutes({
      resolveTeam: (c, candidate) =>
        Promise.resolve(
          candidate && memberships.has(scopeKey(c.get('userId'), candidate))
            ? candidate
            : undefined,
        ),
      getStored: (userId, teamId) => getStoredSessionRecents(userId, teamId, memoryCollection),
      record: (userId, teamId, visit) =>
        recordSessionRecent(userId, teamId, visit, memoryCollection),
      importRecents: (userId, teamId, incoming, pruneIds) =>
        importSessionRecents(userId, teamId, incoming, pruneIds, memoryCollection),
      remove: (userId, teamId, sessionIds) =>
        removeSessionRecents(userId, teamId, sessionIds, memoryCollection),
      readable: (userId, teamId, sessionIds) => {
        const allowed = readableByScope.get(scopeKey(userId, teamId)) ?? new Set<string>()

        return Promise.resolve(new Set(sessionIds.filter((id) => allowed.has(id))))
      },
      now: () => nowMs,
    }),
  )
  app.onError(errorHandler)

  return app
}

const app = buildApp()

beforeEach(() => {
  currentUserId = 'user-a'
  currentAgentRun = undefined
  currentCliToken = undefined
  nowMs = 1_700_000_000_000
  onFindOneHook = undefined
  memberships.clear()
  readableByScope.clear()
  docs.clear()
  memberships.add(scopeKey('user-a', TEAM_A))
  memberships.add(scopeKey('user-a', TEAM_B))
  memberships.add(scopeKey('user-b', TEAM_A))
})

describe('mergeSessionVisits', () => {
  test('deduplicates keeping newest timestamp, sorts descending, and enforces limit', () => {
    const existing = Array.from({ length: 6 }, (_, i) => ({
      sessionId: `s-${String(i)}`,
      openedAt: 100 + i * 10,
    }))
    const incoming = [
      { sessionId: 's-1', openedAt: 999 },
      { sessionId: 's-2', openedAt: 50 },
      { sessionId: 'new-1', openedAt: 500 },
      { sessionId: 'new-2', openedAt: 600 },
      { sessionId: 'new-3', openedAt: 700 },
      { sessionId: 'new-4', openedAt: 800 },
    ]

    const merged = mergeSessionVisits(existing, incoming)

    expect(merged).toHaveLength(MAX_SESSION_RECENTS)
    expect(merged[0]).toEqual({ sessionId: 's-1', openedAt: 999 })
    expect(merged.map((v) => v.sessionId)).toEqual([
      's-1',
      'new-4',
      'new-3',
      'new-2',
      'new-1',
      's-5',
      's-4',
      's-3',
    ])
  })
})

describe('session recents concurrency (CAS)', () => {
  test('two simultaneous visits both survive via CAS retry (insert and update races)', async () => {
    // 1. Race on empty doc (duplicate-key 11000 retry)
    let waiting = 0
    let release!: () => void
    const barrier = new Promise<void>((resolve) => {
      release = resolve
    })

    onFindOneHook = async () => {
      if (waiting < 2) {
        waiting += 1
        if (waiting === 2) release()
        await barrier
      }
    }
    await Promise.all([
      recordSessionRecent(
        'user-a',
        TEAM_A,
        { sessionId: 'first', openedAt: 100 },
        memoryCollection,
      ),
      recordSessionRecent(
        'user-a',
        TEAM_A,
        { sessionId: 'second', openedAt: 200 },
        memoryCollection,
      ),
    ])
    onFindOneHook = undefined

    const afterInsertRace = await getStoredSessionRecents('user-a', TEAM_A, memoryCollection)

    expect(afterInsertRace.revision).toBe(2)
    expect(afterInsertRace.visits).toEqual([
      { sessionId: 'second', openedAt: 200 },
      { sessionId: 'first', openedAt: 100 },
    ])

    // 2. Race on existing doc (revision CAS mismatch retry)
    let updateReads = 0
    let releaseUpdate!: () => void
    const updateBarrier = new Promise<void>((resolve) => {
      releaseUpdate = resolve
    })

    onFindOneHook = async () => {
      if (updateReads < 2) {
        updateReads += 1
        if (updateReads === 2) releaseUpdate()
        await updateBarrier
      }
    }
    await Promise.all([
      recordSessionRecent(
        'user-a',
        TEAM_A,
        { sessionId: 'third', openedAt: 300 },
        memoryCollection,
      ),
      recordSessionRecent(
        'user-a',
        TEAM_A,
        { sessionId: 'fourth', openedAt: 400 },
        memoryCollection,
      ),
    ])
    onFindOneHook = undefined

    const afterUpdateRace = await getStoredSessionRecents('user-a', TEAM_A, memoryCollection)

    expect(afterUpdateRace.revision).toBe(4)
    expect(afterUpdateRace.visits.map((v) => v.sessionId)).toEqual([
      'fourth',
      'third',
      'second',
      'first',
    ])
  })

  test('a visit recorded concurrently with GET pruning is never erased', async () => {
    allowRead('user-a', TEAM_A, 'kept', 'concurrent-visit')
    seedVisits('user-a', TEAM_A, [
      { sessionId: 'revoked', openedAt: 200 },
      { sessionId: 'kept', openedAt: 100 },
    ])

    // Pause GET right before its prune write so a concurrent POST lands first on revision 1 -> 2.
    let releasePrune!: () => void
    const prunePaused = new Promise<void>((resolve) => {
      releasePrune = resolve
    })
    let pruneStarted!: () => void
    const waitPruneStart = new Promise<void>((resolve) => {
      pruneStarted = resolve
    })
    let findCount = 0

    onFindOneHook = async () => {
      findCount += 1
      // Call 1: GET initial read; Call 2: GET prune CAS read -> pause here until POST commits.
      if (findCount === 2) {
        pruneStarted()
        await prunePaused
      }
    }

    const getPromise = app.request(`/session-recents?teamId=${TEAM_A}`)

    await waitPruneStart
    // Concurrent POST commits while GET's prune holds the stale revision.
    const postRes = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId: TEAM_A, sessionId: 'concurrent-visit', openedAt: 500 }),
    })

    expect(postRes.status).toBe(200)
    releasePrune()
    const getRes = await getPromise

    expect(getRes.status).toBe(200)
    onFindOneHook = undefined

    const finalState = await getStoredSessionRecents('user-a', TEAM_A, memoryCollection)

    expect(finalState.visits).toEqual([
      { sessionId: 'concurrent-visit', openedAt: 500 },
      { sessionId: 'kept', openedAt: 100 },
    ])
  })
})

describe('session recents routes', () => {
  test('validates teamId shape and membership before reading or writing', async () => {
    expect((await app.request('/session-recents')).status).toBe(400)
    expect((await app.request('/session-recents?teamId=not-an-object-id')).status).toBe(400)

    currentUserId = 'outsider'
    expect((await app.request(`/session-recents?teamId=${TEAM_A}`)).status).toBe(403)
  })

  test('blocks agent runs, agent tokens, and bot tokens', async () => {
    currentAgentRun = { streamId: 'run-1' } as never
    expect((await app.request(`/session-recents?teamId=${TEAM_A}`)).status).toBe(403)

    currentAgentRun = undefined
    currentCliToken = { kind: 'agent' } as never
    expect((await app.request(`/session-recents?teamId=${TEAM_A}`)).status).toBe(403)

    expect(cliTokenDenied({ kind: 'agent' }, 'GET', '/agent/session-recents')).not.toBeNull()
    expect(cliTokenDenied({ kind: 'run' }, 'POST', '/agent/session-recents/import')).not.toBeNull()
    expect(cliTokenDenied({ kind: 'personal' }, 'GET', '/agent/session-recents')).toBeNull()
  })

  test('records readable sessions, rejects unreadable ones, and isolates by user and team', async () => {
    allowRead('user-a', TEAM_A, 'chat-1', 'chat-2')
    allowRead('user-a', TEAM_B, 'chat-b')

    const denied = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId: TEAM_A, sessionId: 'secret-chat', openedAt: 1000 }),
    })

    expect(denied.status).toBe(404)
    expect(docs.size).toBe(0)

    const r1 = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId: TEAM_A, sessionId: 'chat-1', openedAt: 1000 }),
    })

    expect(r1.status).toBe(200)
    expect(await r1.json()).toEqual({
      visits: [{ sessionId: 'chat-1', openedAt: 1000 }],
      revision: 1,
    })

    const r2 = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teamId: TEAM_A,
        sessionId: 'chat-2',
        openedAt: nowMs + 999_999,
      }),
    })

    expect(r2.status).toBe(200)
    expect(await r2.json()).toEqual({
      visits: [
        { sessionId: 'chat-2', openedAt: nowMs },
        { sessionId: 'chat-1', openedAt: 1000 },
      ],
      revision: 2,
    })

    // Other team is isolated.
    const teamB = await app.request(`/session-recents?teamId=${TEAM_B}`)

    expect(await teamB.json()).toEqual({ visits: [], revision: 0 })

    // Other user in the same team is isolated.
    currentUserId = 'user-b'
    const userB = await app.request(`/session-recents?teamId=${TEAM_A}`)

    expect(await userB.json()).toEqual({ visits: [], revision: 0 })
  })

  test('GET, POST, and DELETE all filter out and prune sessions whose access was revoked', async () => {
    allowRead('user-a', TEAM_A, 'kept', 'revoked-1', 'revoked-2', 'added', 'removed')
    seedVisits('user-a', TEAM_A, [
      { sessionId: 'revoked-1', openedAt: 2000 },
      { sessionId: 'kept', openedAt: 1000 },
    ])

    // GET filters and prunes revoked-1
    revokeRead('user-a', TEAM_A, 'revoked-1')
    const getRes = await app.request(`/session-recents?teamId=${TEAM_A}`)

    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('cache-control')).toBe('no-store')
    expect(await getRes.json()).toEqual({
      visits: [{ sessionId: 'kept', openedAt: 1000 }],
      revision: 2,
    })

    // POST filters and prunes revoked-2 (even though added is readable)
    seedVisits(
      'user-a',
      TEAM_A,
      [
        { sessionId: 'revoked-2', openedAt: 2000 },
        { sessionId: 'kept', openedAt: 1000 },
      ],
      2,
    )
    revokeRead('user-a', TEAM_A, 'revoked-2')
    const postRes = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId: TEAM_A, sessionId: 'added', openedAt: 3000 }),
    })

    expect(postRes.status).toBe(200)
    expect(await postRes.json()).toEqual({
      visits: [
        { sessionId: 'added', openedAt: 3000 },
        { sessionId: 'kept', openedAt: 1000 },
      ],
      revision: 4,
    })

    // DELETE filters and prunes revoked-2 from the remaining list
    seedVisits(
      'user-a',
      TEAM_A,
      [
        { sessionId: 'removed', openedAt: 4000 },
        { sessionId: 'revoked-2', openedAt: 2000 },
        { sessionId: 'kept', openedAt: 1000 },
      ],
      4,
    )
    const delRes = await app.request(`/session-recents/removed?teamId=${TEAM_A}`, {
      method: 'DELETE',
    })

    expect(delRes.status).toBe(200)
    expect(await delRes.json()).toEqual({
      visits: [{ sessionId: 'kept', openedAt: 1000 }],
      revision: 6,
    })
  })

  test('POST /import merges initial local history, drops unreadable sessions, and keeps newest timestamps', async () => {
    allowRead('user-a', TEAM_A, 'shared-1', 'local-only', 'server-only')
    seedVisits('user-a', TEAM_A, [
      { sessionId: 'server-only', openedAt: 3000 },
      { sessionId: 'shared-1', openedAt: 2000 },
      { sessionId: 'stale-removed', openedAt: 4000 },
    ])

    const res = await app.request('/session-recents/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teamId: TEAM_A,
        visits: [
          { sessionId: 'shared-1', openedAt: 2500 },
          { sessionId: 'local-only', openedAt: 1500 },
          { sessionId: 'forbidden-chat', openedAt: 9000 },
        ],
      }),
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      visits: [
        { sessionId: 'server-only', openedAt: 3000 },
        { sessionId: 'shared-1', openedAt: 2500 },
        { sessionId: 'local-only', openedAt: 1500 },
      ],
      revision: 2,
    })
  })

  test('DELETE removes one or multiple sessions even if access was already revoked', async () => {
    allowRead('user-a', TEAM_A, 'a', 'c')
    seedVisits('user-a', TEAM_A, [
      { sessionId: 'a', openedAt: 3000 },
      { sessionId: 'b', openedAt: 2000 },
      { sessionId: 'c', openedAt: 1000 },
    ])

    const single = await app.request(`/session-recents/b?teamId=${TEAM_A}`, { method: 'DELETE' })

    expect(single.status).toBe(200)
    expect(await single.json()).toEqual({
      visits: [
        { sessionId: 'a', openedAt: 3000 },
        { sessionId: 'c', openedAt: 1000 },
      ],
      revision: 2,
    })

    const missing = await app.request(`/session-recents?teamId=${TEAM_A}`, { method: 'DELETE' })

    expect(missing.status).toBe(400)

    const batch = await app.request(`/session-recents?teamId=${TEAM_A}&sessionId=a&sessionId=c`, {
      method: 'DELETE',
    })

    expect(batch.status).toBe(200)
    expect(await batch.json()).toEqual({ visits: [], revision: 3 })
  })
})
