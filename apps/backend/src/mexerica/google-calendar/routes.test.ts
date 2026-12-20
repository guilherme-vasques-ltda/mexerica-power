import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'

import access from '../../routes/route-access.json' with { type: 'json' }

import { createGoogleCalendarRoutes } from './routes'

import type { AuthVariables } from '@/lib/identity/request-variables'

type Caller = Partial<AuthVariables>

const PREFIX = '/teams/:teamId/google-calendar'

/** Every route of the person's calendar, as the server lists them, with sample ids. */
const ROUTES = Object.keys(access)
  .filter((key) => key.split(' ')[1]!.startsWith(PREFIX))
  .map((key) => {
    const [method, path] = key.split(' ') as [string, string]

    return {
      method,
      path: path
        .replace(':teamId', 'team-1')
        .replace(':calendarId', 'cal-1')
        .replace(':eventId', 'evt-1')
        .replace(':id', '0123456789abcdef01234567'),
    }
  })

function app(caller: Caller) {
  const root = new Hono<{ Variables: AuthVariables & { teamId: string } }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    for (const [key, value] of Object.entries({ userId: 'ana', ...caller }))
      c.set(key as never, value as never)
    c.set('teamId', 'team-1')
    await next()
  })
  root.route('/teams/:teamId/google-calendar', createGoogleCalendarRoutes().team)

  return root
}

const send = (caller: Caller, method: string, path: string) =>
  app(caller).request(`${path}${path.endsWith('/events') ? '?from=a&to=b' : ''}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
  })

describe('the person’s calendar routes answer only the person signed in to the app', () => {
  test('every route of the calendar is listed', () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(10)
  })

  const callers: [string, Caller][] = [
    ['no sign-in session', {}],
    ['an agent run', { sessionId: 's', agentRun: true }],
    ['a personal CLI token', { cliToken: { kind: 'personal' } as never }],
    ['a Bot’s CLI token', { cliToken: { kind: 'agent', botSessionId: 'bot-1' } as never }],
    ['a conversation’s runtime token', { sessionId: 's', previewConversationOwnerUserId: 'ana' }],
    [
      'a conversation token with a credential limit',
      { sessionId: 's', previewCredentialLimit: {} },
    ],
  ]

  for (const [name, caller] of callers) {
    test(`refused before anything runs: ${name}`, async () => {
      for (const { method, path } of ROUTES) {
        const res = await send(caller, method, path)
        const body = (await res.json()) as { code?: string; error?: { code?: string } }

        expect(res.status).toBe(403)
        expect(JSON.stringify(body)).toContain('google_calendar_person_only')
      }
    })
  }
})

describe('the server’s token rules keep the calendar for a sign-in', () => {
  test('every CLI token kind, agent runs and Bot tokens are refused on every route', () => {
    for (const { method, path } of ROUTES) {
      expect(cliTokenDenied({ kind: 'personal' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'agent' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'run' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'personal', botSessionId: 'b1' }, method, path)).not.toBeNull()
    }
  })

  test('the OAuth callback and other team routes keep their rules', () => {
    expect(
      cliTokenDenied({ kind: 'personal' }, 'GET', '/mexerica/google-calendar/oauth/callback'),
    ).toBeNull()
    expect(cliTokenDenied({ kind: 'personal' }, 'GET', '/teams/team-1/google-calendars')).toBeNull()
  })
})
