import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { MailService } from './service'
import type { AuthVariables } from '@/middleware/auth'

const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const OTHER_TEAM = '64b5f1c2e4b0a1d2c3e4f502'

useIdentity({
  authenticateToken: async (token: string) =>
    token === 'member' || token === 'no-session'
      ? ({
          user: { id: '64b5f1c2e4b0a1d2c3e4f5aa', email: 'member@example.com', name: 'Member' },
          ...(token === 'member' ? { sessionId: 'session-1' } : {}),
        } as never)
      : null,
  getTeamMembership: async (_userId: string, teamId: string) =>
    teamId === TEAM ? ({ role: 'member', team: { _id: teamId } } as never) : null,
})

const { createMailRoutes, stateView } = await import('./routes')
const { requirePerson } = await import('../plugins/routes')
const { requireAuth, requireTeamMember } = await import('@/middleware/auth/core')
const calls: string[] = []
const service = {
  accounts: async (scope) => {
    calls.push(`${scope.teamId}:${scope.userId}`)

    return []
  },
} as Partial<MailService> as MailService

const get = (path: string, token: string | null = 'member', enabled = true) => {
  const root = new Hono()

  root.onError(errorHandler)
  root.route(
    '/mexerica-mail',
    createMailRoutes<AuthVariables>(
      { guards: [requireAuth, requireTeamMember()], person: requirePerson },
      service,
      () => enabled,
    ),
  )

  return root.request(`/mexerica-mail${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
}

describe('mail routes', () => {
  test('do not exist while the flag is off, signed in or not', async () => {
    for (const token of ['member', null])
      expect((await get(`/v1/${TEAM}/accounts`, token, false)).status).toBe(404)
  })

  test('answer only a person signed in to an app, in their own team', async () => {
    expect((await get(`/v1/${TEAM}/accounts`, null)).status).toBe(401)
    expect((await get(`/v1/${TEAM}/accounts`, 'no-session')).status).toBe(403)
    expect((await get(`/v1/${OTHER_TEAM}/accounts`)).status).toBeGreaterThanOrEqual(400)
    expect(calls).toEqual([])
    const answer = await get(`/v1/${TEAM}/accounts`)

    expect(await answer.json()).toEqual({ accounts: [] })
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(calls).toEqual([`${TEAM}:64b5f1c2e4b0a1d2c3e4f5aa`])
  })

  test('say what an app may offer, so an older server offers nothing', () => {
    expect(stateView(true)).toMatchObject({
      active: true,
      mail: { features: ['forward', 'search'] },
    })
  })
})
