// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { MessageSearchQuery } from './types'

const TEAM_ID = '64b5f1c2e4b0a1d2c3e4f501'
const USER_ID = '64b5f1c2e4b0a1d2c3e4f502'

useIdentity({
  authenticateToken: async (token: string) =>
    token === 'valid-token' || token === 'signed-in'
      ? ({
          user: { id: USER_ID, email: 'ana@example.com', name: 'Ana' },
          ...(token === 'signed-in' ? { sessionId: 's1' } : {}),
        } as never)
      : null,
  authenticateSession: async (token: string) =>
    token === 'valid-token'
      ? ({ user: { id: USER_ID, email: 'ana@example.com', name: 'Ana' }, sessionId: 's1' } as never)
      : null,
  getTeamMembership: async (_userId: string, teamId: string) =>
    teamId === TEAM_ID ? ({ teamId, role: 'member' } as never) : null,
})

const { createMessageSearchRoutes } = await import('./routes')
const { resolveVerifiedTeamId } = await import('@/routes/agent/team-scope')

function buildApp(
  captured?: MessageSearchQuery[],
  memories?: unknown[],
  offersFiles?: () => boolean,
) {
  const app = new Hono()

  app.route(
    '/mexerica-search',
    createMessageSearchRoutes({
      verifyTeamId: resolveVerifiedTeamId,
      offersFiles,
      searchMemories: async (viewer, query) => {
        memories?.push({ ...viewer, query })

        return { items: [], hasMore: false }
      },
      search: async (query) => {
        captured?.push(query)

        return {
          hits: [],
          nextCursor: null,
          hasMore: false,
          indexingPending: false,
        }
      },
    }),
  )
  app.onError(errorHandler)

  return app
}

describe('GET /mexerica-search/messages', () => {
  test('requires authentication', async () => {
    const res = await buildApp().request(`/mexerica-search/messages?teamId=${TEAM_ID}&q=hello`)

    expect(res.status).toBe(401)
  })

  test('validates teamId, ownerId, limit, and cursor with HTTP 400 and membership with HTTP 403', async () => {
    const app = buildApp()
    const headers = { Authorization: 'Bearer valid-token' }

    expect((await app.request('/mexerica-search/messages?q=hello', { headers })).status).toBe(400)
    expect(
      (await app.request('/mexerica-search/messages?teamId=bad-id&q=hello', { headers })).status,
    ).toBe(400)
    expect(
      (
        await app.request(`/mexerica-search/messages?teamId=${TEAM_ID}&ownerId=bad&q=hello`, {
          headers,
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await app.request(`/mexerica-search/messages?teamId=${TEAM_ID}&q=hello&limit=99`, {
          headers,
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await app.request(
          `/mexerica-search/messages?teamId=${TEAM_ID}&q=hello&cursor=${'x'.repeat(260)}`,
          { headers },
        )
      ).status,
    ).toBe(400)

    const otherTeam = '64b5f1c2e4b0a1d2c3e4f599'

    expect(
      (await app.request(`/mexerica-search/messages?teamId=${otherTeam}&q=hello`, { headers }))
        .status,
    ).toBe(403)
  })

  test('returns 200 with Cache-Control: no-store and parsed parameters', async () => {
    const captured: MessageSearchQuery[] = []
    const app = buildApp(captured)
    const res = await app.request(
      `/mexerica-search/messages?teamId=${TEAM_ID}&q=deploy&match=attachment&archived=include&limit=15`,
      { headers: { Authorization: 'Bearer valid-token' } },
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({
      hits: [],
      nextCursor: null,
      hasMore: false,
      indexingPending: false,
      files: { unread: [] },
    })
    expect(captured).toEqual([
      {
        teamId: TEAM_ID,
        viewerUserId: USER_ID,
        q: 'deploy',
        ownerId: undefined,
        match: 'attachment',
        archived: 'include',
        limit: 15,
        cursor: undefined,
      },
    ])
  })

  test('with the files turned off, never announces them nor searches inside them', async () => {
    const captured: MessageSearchQuery[] = []
    const res = await buildApp(captured, [], () => false).request(
      `/mexerica-search/messages?teamId=${TEAM_ID}&q=deploy&inFiles=1`,
      { headers: { Authorization: 'Bearer valid-token' } },
    )

    expect(res.status).toBe(200)
    expect(await res.json()).not.toHaveProperty('files')
    expect(captured[0]?.inFiles).toBeFalsy()
  })
})

describe('GET /mexerica-search/memories', () => {
  const headers = { Authorization: 'Bearer signed-in' }
  const path = (teamId: string, q: string) =>
    `/mexerica-search/memories?teamId=${teamId}&q=${encodeURIComponent(q)}`

  test('searches as the signed-in person in a team of theirs, and is never cached', async () => {
    const asked: unknown[] = []
    const res = await buildApp([], asked).request(path(TEAM_ID, ' frete '), { headers })

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(asked).toEqual([{ teamId: TEAM_ID, userId: USER_ID, query: 'frete' }])
  })

  test('refuses no sign-in, a token that is not the person, another team and fewer than 2 characters without searching', async () => {
    const asked: unknown[] = []
    const app = buildApp([], asked)

    const bot = { Authorization: 'Bearer valid-token' }

    expect((await app.request(path(TEAM_ID, 'frete'))).status).toBe(401)
    expect((await app.request(path(TEAM_ID, 'frete'), { headers: bot })).status).toBe(403)
    expect((await app.request(path('64b5f1c2e4b0a1d2c3e4f599', 'frete'), { headers })).status).toBe(
      403,
    )
    expect((await app.request(path(TEAM_ID, 'f'), { headers })).status).toBe(400)
    expect(asked).toEqual([])
  })
})
