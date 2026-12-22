import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { createDefaultModelRoutes, defaultModelCapabilities } from './routes'

import type { TeamDefaultModel } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

function harness(
  auth: Partial<TeamAuthVariables> = {},
  stillAdmin = () => true,
  checkCatalog?: () => Promise<void>,
  runtimeAccessible = () => true,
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
      save: async (teamId, value, actor) => {
        expect(teamId).toBe('team')
        expect(actor.userId).toBe('admin')
        expect(actor.sessionId).toBe('human')
        if (!stillAdmin()) throw new AppError(403, 'forbidden', 'Access denied')
        saved.value = value
      },
      offers: async (teamId, { runtimeId, model }, userId) => {
        await checkCatalog?.()

        return (
          teamId === 'team' && userId === 'admin' && runtimeId === 'rt-codex' && model === 'gpt-6.3'
        )
      },
      catalog: async () => {
        await checkCatalog?.()

        return { options: [], kept: {} }
      },
      confirmRuntime: async (teamId, runtimeId, userId) => {
        expect([teamId, runtimeId, userId]).toEqual(['team', 'rt-codex', 'admin'])
        if (!runtimeAccessible()) throw new AppError(403, 'forbidden', 'Access denied')
      },
      confirmRead: async (teamId, actor) => {
        expect(teamId).toBe('team')
        expect(actor.userId).toBe('admin')
        if (!stillAdmin()) throw new AppError(403, 'forbidden', 'Access denied')
      },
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
  expect(defaultModelCapabilities()).toEqual({ teamDefaultModel: 2 })
})

test('a catalog and the setting are withheld when access is lost during the read', async () => {
  let allowed = true
  const { app, saved } = harness(
    {},
    () => allowed,
    async () => {
      allowed = false
    },
  )

  saved.value = { runtimeId: 'rt-codex', model: 'gpt-6.3' }
  const catalog = await app.request('/?version=2&catalog=rt-codex')

  expect(catalog.status).toBe(403)
  expect(await catalog.text()).not.toContain('gpt-6.3')
  const setting = await app.request('/')

  expect(setting.status).toBe(403)
  expect(await setting.text()).not.toContain('gpt-6.3')
})

test('only a personal session may use the current picker or clear a setting', async () => {
  for (const auth of [
    { sessionId: undefined },
    { agentRun: true },
    { cliToken: { kind: 'cli' } },
  ] as Partial<TeamAuthVariables>[]) {
    const { app, put } = harness(auth)

    expect((await app.request('/?version=2&catalog=rt-codex')).status).toBe(403)
    expect((await app.request('/?version=2')).status).toBe(403)
    expect((await put(null)).status).toBe(403)
  }
})

test('the new client requests the current contract and the previous body still works', async () => {
  const { app, saved } = harness()

  expect(await (await app.request('/?version=2')).json()).toEqual({
    version: 2,
    defaultModel: null,
  })
  expect(await (await app.request('/?version=2&catalog=rt-codex')).json()).toEqual({
    version: 2,
    status: 'dormant',
    options: [],
  })
  const put = (version: number) =>
    app.request('/', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version, defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }),
    })

  expect((await put(3)).status).toBe(400)
  expect((await put(2)).status).toBe(200)
  expect(await (await app.request('/')).json()).toEqual({ defaultModel: saved.value })
})

test('a connection withdrawn while its catalog loads is not returned or saved', async () => {
  let reachable = true
  const { app, put, saved } = harness(
    {},
    () => true,
    async () => {
      reachable = false
    },
    () => reachable,
  )

  expect((await app.request('/?version=2&catalog=rt-codex')).status).toBe(403)
  reachable = true
  expect((await put({ runtimeId: 'rt-codex', model: 'gpt-6.3' })).status).toBe(403)
  expect(saved.value).toBeNull()
  expect((await put(null)).status).toBe(200)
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
