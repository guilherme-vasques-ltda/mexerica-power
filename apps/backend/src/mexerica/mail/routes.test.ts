import { describe, expect, spyOn, test } from 'bun:test'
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
const flow = await import('./sign-in/flow')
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

  test('say when an own reply can be linked to a project decision', () => {
    const saved = process.env.MEXERICA_MAIL_FOLLOW_UPS

    try {
      process.env.MEXERICA_MAIL_FOLLOW_UPS = 'false'
      expect(stateView(true).mail).not.toHaveProperty('ownReplyDecisionLinks')
      process.env.MEXERICA_MAIL_FOLLOW_UPS = 'true'
      expect(stateView(true).mail.ownReplyDecisionLinks).toBe(true)
    } finally {
      if (saved === undefined) delete process.env.MEXERICA_MAIL_FOLLOW_UPS
      else process.env.MEXERICA_MAIL_FOLLOW_UPS = saved
    }
  })

  test('the provider\u2019s return needs no sign-in, tells nothing and opens the app', async () => {
    const app = createMailRoutes<AuthVariables>(
      { guards: [requireAuth, requireTeamMember()], person: requirePerson },
      service,
      () => true,
    )
    const answer = await app.request('/oauth/gmail/callback?state=made-up&code=secret-code')
    const page = await answer.text()

    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(answer.headers.get('referrer-policy')).toBe('no-referrer')
    expect(page).toContain('mail-sign-in-callback?error=mail_sign_in_expired')
    expect(page).not.toContain('secret-code')
  })

  test('a return the server could not finish is never told as a wrong password', async () => {
    const back = spyOn(flow, 'signInReturned').mockRejectedValue(new Error('down'))

    try {
      const app = createMailRoutes<AuthVariables>(
        { guards: [requireAuth, requireTeamMember()], person: requirePerson },
        service,
        () => true,
      )
      const answer = await app.request('/oauth/gmail/callback?state=made-up&code=secret-code')

      expect(await answer.text()).toContain('mail-sign-in-callback?error=mail_sign_in_refused')
    } finally {
      back.mockRestore()
    }
  })

  test('are offered by default, but not on a server without its credential key', async () => {
    const names = ['LINEAR_TOKEN_ENCRYPTION_KEY', 'MEXERICA_MAIL'] as const
    const saved = names.map((name) => process.env[name])
    const status = async () => {
      const app = createMailRoutes<AuthVariables>(
        { guards: [requireAuth, requireTeamMember()], person: requirePerson },
        service,
      )

      app.onError(errorHandler)

      return (
        await app.request(`/v1/${TEAM}/accounts`, { headers: { authorization: 'Bearer member' } })
      ).status
    }

    try {
      for (const name of names) delete process.env[name]
      expect(await status()).toBe(404)
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'c'.repeat(64)
      expect(await status()).toBe(200)
      process.env.MEXERICA_MAIL = 'false'
      expect(await status()).toBe(404)
    } finally {
      names.forEach((name, index) => {
        if (saved[index] === undefined) delete process.env[name]
        else process.env[name] = saved[index]
      })
    }
  })
})
