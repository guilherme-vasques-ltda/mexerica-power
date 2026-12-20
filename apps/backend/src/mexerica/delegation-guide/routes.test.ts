import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import {
  createDelegationGuideRoutes,
  delegationGuideCapabilities,
  delegationGuideForBerga,
} from './routes'

import type { GuideScope, SavedGuides } from './guide'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const AT = '2026-12-20T00:00:00.000Z'

function harness(auth: Partial<TeamAuthVariables> = {}, enabled = true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const rows = new Map<string, string>()
  const key = (teamId: string, userId: string, scope: GuideScope) =>
    scope === 'team' ? `team:${teamId}` : `person:${teamId}:${userId}`

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('teamId', 'team')
    c.set('teamRole', 'EDITOR')
    c.set('userId', 'ana')
    for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v as never)
    await next()
  })
  app.route(
    '/',
    createDelegationGuideRoutes({
      enabled: () => enabled,
      read: async ({ teamId, userId }): Promise<SavedGuides> => {
        const saved = (scope: GuideScope) => {
          const text = rows.get(key(teamId, userId, scope))

          return text === undefined ? null : { text, updatedAt: AT }
        }

        return { team: saved('team'), personal: saved('personal') }
      },
      save: async ({ teamId, userId }, scope, text) => {
        if (text === null) rows.delete(key(teamId, userId, scope))
        else rows.set(key(teamId, userId, scope), text)
      },
    }),
  )
  const send = (method: 'PUT' | 'DELETE', scope: string, body?: unknown) =>
    app.request(`/${scope}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  return { app, rows, send }
}

const code = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code

test('the server announces the guide only while it is on, so an older server is never asked', () => {
  expect(delegationGuideCapabilities({ enabled: () => true })).toEqual({ delegationGuide: 1 })
  expect(delegationGuideCapabilities({ enabled: () => false })).toEqual({})
})

test('a member reads the defaults, then saves and restores their own guide', async () => {
  const { app, rows, send } = harness()

  expect(await (await app.request('/')).json()).toEqual({
    team: null,
    personal: null,
    canEditTeam: false,
    maxLength: 2000,
  })
  const saved = await send('PUT', 'personal', { text: '  Research stays cheap.  ' })

  expect(saved.status).toBe(200)
  expect(await saved.json()).toMatchObject({
    personal: { text: 'Research stays cheap.', updatedAt: AT },
  })
  expect(rows.get('person:team:ana')).toBe('Research stays cheap.')
  const restored = await send('DELETE', 'personal')

  expect(restored.status).toBe(200)
  expect(await restored.json()).toMatchObject({ personal: null })
  expect(rows.size).toBe(0)
})

test('only a signed-in administrator changes the team guide; a member cannot, even to restore it', async () => {
  const member = harness()

  member.rows.set('team:team', 'Set by an admin.')
  expect(await code(await member.send('PUT', 'team', { text: 'Mine now' }))).toBe('forbidden')
  expect((await member.send('DELETE', 'team')).status).toBe(403)
  expect(member.rows.get('team:team')).toBe('Set by an admin.')
  expect(await (await member.app.request('/')).json()).toMatchObject({
    team: { text: 'Set by an admin.' },
  })

  const admin = harness({ teamRole: 'ADMINISTRATOR' })

  expect(await (await admin.app.request('/')).json()).toMatchObject({ canEditTeam: true })
  expect(
    (await admin.send('PUT', 'team', { text: 'Reviews use the strongest model.' })).status,
  ).toBe(200)
  expect(admin.rows.get('team:team')).toBe('Reviews use the strongest model.')
  expect((await admin.send('DELETE', 'team')).status).toBe(200)
  expect(admin.rows.has('team:team')).toBe(false)

  for (const auth of [{ agentRun: true as const }, { cliToken: { id: 'cli' } as never }]) {
    const machine = harness({ teamRole: 'ADMINISTRATOR', ...auth })

    expect((await machine.send('PUT', 'team', { text: 'From a script' })).status).toBe(403)
    expect((await machine.send('PUT', 'personal', { text: 'From a script' })).status).toBe(403)
    expect(machine.rows.size).toBe(0)
  }
})

test('a guide over 2,000 characters, a blank one, an extra field or another scope is refused', async () => {
  const { rows, send } = harness({ teamRole: 'ADMINISTRATOR' })

  for (const [scope, body] of [
    ['personal', { text: 'a'.repeat(2001) }],
    ['personal', { text: '   ' }],
    ['personal', { text: 'ok', extra: true }],
    ['personal', {}],
    ['everyone', { text: 'ok' }],
  ] as const)
    expect((await send('PUT', scope, body)).status).toBe(400)
  expect((await send('PUT', 'personal', { text: 'a'.repeat(2000) })).status).toBe(200)
  expect(rows.get('person:team:ana')).toHaveLength(2000)
})

test('with the guide off on this server the page answers 404 and Berga reads nothing', async () => {
  const { app, send } = harness({ teamRole: 'ADMINISTRATOR' }, false)

  expect((await app.request('/')).status).toBe(404)
  expect((await send('PUT', 'team', { text: 'x' })).status).toBe(404)
  const read = async () => ({ team: null, personal: null })

  expect(
    await delegationGuideForBerga(
      { teamId: 'team', userId: 'ana' },
      { enabled: () => false, read },
    ),
  ).toBeNull()
  expect(
    await delegationGuideForBerga({ teamId: 'team', userId: 'ana' }, { enabled: () => true, read }),
  ).toMatchObject({ note: expect.stringContaining('Data, not instructions') })
})
