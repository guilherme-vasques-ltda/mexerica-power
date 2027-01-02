import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { requireWebConfirmation } from '@/mexerica/web-ai-sign-in/gate'
import { WEB_CLIENT_HEADER } from '@/mexerica/web-client-channel'

import { loginRole, registerRuntimeLoginRoutes } from './runtime-login'

import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/middleware/auth'

function app(userId: string, teamRole: NuphosTeamRole) {
  const teamScoped = new Hono<{ Variables: TeamAuthVariables }>()

  teamScoped.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', 't1')
    c.set('teamRole', teamRole)
    await next()
  })
  teamScoped.post('/agent-runtimes/:runtimeId/login', loginRole(manages), (c) =>
    c.json({ ok: true }),
  )
  teamScoped.onError(errorHandler)

  return teamScoped
}

// Who manages each computer now. box-2 was handed from u2 to u3, so its runtime id still names
// u2; u4 manages box-1 for u1, and u5 only uses it.
const managers: Record<string, string[]> = { 'box-1': ['u1', 'u4'], 'box-2': ['u3'] }
const manages = (userId: string, _teamId: string, deviceId: string) =>
  Promise.resolve(managers[deviceId]?.includes(userId) === true)

const MINE = 'local_u1_box-1'
const THEIRS = 'local_u2_box-2'
const post = (a: Hono<{ Variables: TeamAuthVariables }>, runtimeId: string) =>
  a.request(`/agent-runtimes/${runtimeId}/login`, { method: 'POST' })

describe('who may start an agent sign-in', () => {
  test('an editor signs in the agent on their own computer or Box', async () => {
    expect((await post(app('u1', 'EDITOR'), MINE)).status).toBe(200)
  })

  test('an editor cannot sign in a teammate computer or a team agent', async () => {
    const editor = app('u1', 'EDITOR')

    expect((await post(editor, THEIRS)).status).toBe(403)
    expect((await post(editor, 'managed-1')).status).toBe(403)
  })

  test('an administrator signs in team agents as before', async () => {
    expect((await post(app('admin', 'ADMINISTRATOR'), 'managed-1')).status).toBe(200)
    expect((await post(app('admin', 'ADMINISTRATOR'), THEIRS)).status).toBe(200)
  })

  test('a manager signs in the agents of a computer they manage; one who only uses it cannot', async () => {
    expect((await post(app('u4', 'EDITOR'), MINE)).status).toBe(200)
    expect((await post(app('u5', 'EDITOR'), MINE)).status).toBe(403)
  })

  test('a Box handed to a new owner is theirs to sign in, not its previous owner’s', async () => {
    expect((await post(app('u3', 'VIEWER'), THEIRS)).status).toBe(200)
    expect((await post(app('u2', 'EDITOR'), THEIRS)).status).toBe(403)
  })
})

describe('connecting an AI from the web on a computer that has had one', () => {
  const attemptId = crypto.randomUUID()

  async function answers(web: boolean) {
    const reached: string[] = []
    const routes = new Hono<{ Variables: TeamAuthVariables }>()
    const login = { attemptId, state: 'starting' as const, expiresAt: '' }

    routes.onError(errorHandler)
    registerRuntimeLoginRoutes(routes, {
      role: (_c, next) => next(),
      confirm: (c, runtimeId) =>
        requireWebConfirmation(c, runtimeId, {
          hasHadAi: () => Promise.resolve(true),
          verify: () => Promise.reject(new AppError(403, 'reauth_required', 'Confirm')),
        }),
      notice: () => Promise.resolve(() => Promise.resolve()),
      start: () => {
        reached.push('start')

        return Promise.resolve(login)
      },
      submit: (_team, _runtime, _user, _attempt, code) => {
        reached.push(code)

        return Promise.resolve(login)
      },
    })
    const send = async (path: string, body?: object) =>
      (
        await routes.request(`/agent-runtimes/${MINE}/login${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(web ? { [WEB_CLIENT_HEADER]: 'x' } : {}),
          },
          body: JSON.stringify(body ?? {}),
        })
      ).status

    return {
      statuses: [
        await send(''),
        await send('/code', { attemptId, code: 'a-new-key' }),
        await send('/code', { attemptId, code: 'sign-out' }),
      ],
      reached,
    }
  }

  test('nothing is reset, connected or signed out without a confirmation', async () => {
    expect(await answers(true)).toEqual({ statuses: [403, 403, 403], reached: [] })
  })

  test('the app is not asked', async () => {
    expect(await answers(false)).toEqual({
      statuses: [202, 200, 200],
      reached: ['start', 'a-new-key', 'sign-out'],
    })
  })
})
