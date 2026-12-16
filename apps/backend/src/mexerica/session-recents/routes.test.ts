import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'

import { createSessionRecentsRoutes } from './routes'
import { MAX_SESSION_RECENTS, mergeSessionVisits } from './store'

import type { SessionRecentVisit } from './store'
import type { AuthVariables } from '@/middleware/auth'

const TEAM_A = '507f1f77bcf86cd799439011'
const TEAM_B = '507f1f77bcf86cd799439022'

let currentUserId = 'user-a'
let currentAgentRun: AuthVariables['agentRun']
let currentCliToken: AuthVariables['cliToken']
let nowMs = 1_700_000_000_000

const memberships = new Set<string>()
const readableByScope = new Map<string, Set<string>>()
const storedByScope = new Map<string, SessionRecentVisit[]>()

const scopeKey = (userId: string, teamId: string) => `${userId}:${teamId}`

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
      getStored: (userId, teamId) =>
        Promise.resolve([...(storedByScope.get(scopeKey(userId, teamId)) ?? [])]),
      replaceStored: (userId, teamId, visits) => {
        const normalized = mergeSessionVisits(visits, [])

        storedByScope.set(scopeKey(userId, teamId), normalized)

        return Promise.resolve(normalized)
      },
      record: (userId, teamId, visit) => {
        const key = scopeKey(userId, teamId)
        const merged = mergeSessionVisits(storedByScope.get(key) ?? [], [visit])

        storedByScope.set(key, merged)

        return Promise.resolve(merged)
      },
      remove: (userId, teamId, sessionIds) => {
        const key = scopeKey(userId, teamId)
        const drop = new Set(sessionIds)
        const remaining = (storedByScope.get(key) ?? []).filter(
          (visit) => !drop.has(visit.sessionId),
        )

        storedByScope.set(key, remaining)

        return Promise.resolve(remaining)
      },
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
  memberships.clear()
  readableByScope.clear()
  storedByScope.clear()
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
    expect(storedByScope.size).toBe(0)

    const r1 = await app.request('/session-recents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId: TEAM_A, sessionId: 'chat-1', openedAt: 1000 }),
    })

    expect(r1.status).toBe(200)
    expect(await r1.json()).toEqual({ visits: [{ sessionId: 'chat-1', openedAt: 1000 }] })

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
    })

    // Other team is isolated.
    const teamB = await app.request(`/session-recents?teamId=${TEAM_B}`)

    expect(await teamB.json()).toEqual({ visits: [] })

    // Other user in the same team is isolated.
    currentUserId = 'user-b'
    const userB = await app.request(`/session-recents?teamId=${TEAM_A}`)

    expect(await userB.json()).toEqual({ visits: [] })
  })

  test('GET filters out sessions whose access was revoked and prunes them from storage', async () => {
    allowRead('user-a', TEAM_A, 'kept', 'revoked')
    storedByScope.set(scopeKey('user-a', TEAM_A), [
      { sessionId: 'revoked', openedAt: 2000 },
      { sessionId: 'kept', openedAt: 1000 },
    ])

    revokeRead('user-a', TEAM_A, 'revoked')
    const res = await app.request(`/session-recents?teamId=${TEAM_A}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ visits: [{ sessionId: 'kept', openedAt: 1000 }] })
    expect(storedByScope.get(scopeKey('user-a', TEAM_A))).toEqual([
      { sessionId: 'kept', openedAt: 1000 },
    ])
  })

  test('POST /import merges initial local history, drops unreadable sessions, and keeps newest timestamps', async () => {
    allowRead('user-a', TEAM_A, 'shared-1', 'local-only', 'server-only')
    storedByScope.set(scopeKey('user-a', TEAM_A), [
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
    })
  })

  test('DELETE removes one or multiple sessions even if access was already revoked', async () => {
    storedByScope.set(scopeKey('user-a', TEAM_A), [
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
    })

    const missing = await app.request(`/session-recents?teamId=${TEAM_A}`, { method: 'DELETE' })

    expect(missing.status).toBe(400)

    const batch = await app.request(`/session-recents?teamId=${TEAM_A}&sessionId=a&sessionId=c`, {
      method: 'DELETE',
    })

    expect(batch.status).toBe(200)
    expect(await batch.json()).toEqual({ visits: [] })
  })
})
