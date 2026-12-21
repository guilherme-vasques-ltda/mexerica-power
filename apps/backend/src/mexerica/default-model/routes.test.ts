import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createDefaultModelRoutes, defaultModelCapabilities } from './routes'

import type { TeamDefaultModel } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

function harness(
  auth: Partial<TeamAuthVariables> = {},
  stillAdmin = () => true,
  checkCatalog?: () => Promise<void>,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const saved: { value: TeamDefaultModel | null } = { value: null }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('teamId', 'team')
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('userId', 'admin')
    for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v as never)
    await next()
  })
  app.route(
    '/',
    createDefaultModelRoutes({
      read: async (teamId) => (teamId === 'team' ? saved.value : null),
      save: async (teamId, value) => {
        expect(teamId).toBe('team')
        saved.value = value
      },
      offers: async (teamId, { runtimeId, model }, userId) => {
        await checkCatalog?.()

        return (
          teamId === 'team' && userId === 'admin' && runtimeId === 'rt-codex' && model === 'gpt-6.3'
        )
      },
      stillAdmin: async (userId, teamId) => userId === 'admin' && teamId === 'team' && stillAdmin(),
    }),
  )
  const put = (defaultModel: unknown) =>
    app.request('/', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaultModel }),
    })

  return { app, saved, put }
}

test('membership must still allow editing at the write, including for a clear', async () => {
  let allowed = true
  const started = Promise.withResolvers<void>()
  const catalog = Promise.withResolvers<void>()
  const { saved, put } = harness(
    {},
    () => allowed,
    () => {
      started.resolve()

      return catalog.promise
    },
  )
  const chosen = { runtimeId: 'rt-codex', model: 'gpt-6.3' }
  const pending = put(chosen)

  await started.promise
  allowed = false
  catalog.resolve()
  expect((await pending).status).toBe(403)
  expect(saved.value).toBeNull()
  saved.value = chosen
  expect((await put(null)).status).toBe(403)
  expect(saved.value).toEqual(chosen)
})

test('the server announces the default model, so an older server is never asked for it', () => {
  expect(defaultModelCapabilities()).toEqual({ teamDefaultModel: 1 })
})

test('an administrator sets a model its connection offers, any member reads it, and null clears it', async () => {
  const { app, saved, put } = harness()

  expect(await (await app.request('/')).json()).toEqual({ defaultModel: null })
  const set = await put({ runtimeId: 'rt-codex', model: 'gpt-6.3' })

  expect(set.status).toBe(200)
  expect(saved).toEqual({ value: { runtimeId: 'rt-codex', model: 'gpt-6.3' } })
  expect(await (await app.request('/')).json()).toEqual({
    defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' },
  })
  expect((await put(null)).status).toBe(200)
  expect(saved.value).toBeNull()
})

test('a model the connection does not offer, or a malformed body, is refused and nothing is saved', async () => {
  const { saved, put } = harness()

  const refused = await put({ runtimeId: 'rt-codex', model: 'made-up' })

  expect(refused.status).toBe(400)
  expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
    'model_not_offered',
  )
  expect((await put({ runtimeId: 'rt-codex' })).status).toBe(400)
  expect((await put({ runtimeId: 'rt-codex', model: 'gpt-6.3', extra: 1 })).status).toBe(400)
  expect(saved.value).toBeNull()
})

test('only a signed-in administrator may change it; members still read it', async () => {
  for (const auth of [
    { teamRole: 'EDITOR' },
    { teamRole: 'VIEWER' },
    { cliToken: { kind: 'cli' } },
    { agentRun: true },
  ] as Partial<TeamAuthVariables>[]) {
    const { app, saved, put } = harness(auth)

    expect((await put({ runtimeId: 'rt-codex', model: 'gpt-6.3' })).status).toBe(403)
    expect(saved.value).toBeNull()
    expect((await app.request('/')).status).toBe(200)
  }
})
