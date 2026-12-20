import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler, AppError } from '@/lib/errors'

import { createFallbackSettingsRoutes, fallbackModelsCapabilities } from './routes'

import type { FallbackSettings } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const models = [
  { runtimeId: 'first', model: 'first-model' },
  { runtimeId: 'second', model: 'second-model' },
]

function harness(auth: Partial<TeamAuthVariables> = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  let state: FallbackSettings = { enabled: true, models: [] }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', 'team')
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('userId', 'admin')
    for (const [key, value] of Object.entries(auth))
      c.set(key as keyof TeamAuthVariables, value as never)
    await next()
  })
  app.route(
    '/',
    createFallbackSettingsRoutes(
      async (c, next) => {
        if (c.get('teamRole') !== 'ADMINISTRATOR') throw new AppError(403, 'forbidden', 'Forbidden')
        await next()
      },
      {
        read: () => Promise.resolve(state),
        save: (teamId, patch) => {
          expect(teamId).toBe('team')
          state = { ...state, ...patch }

          return Promise.resolve(state)
        },
        offers: (teamId, userId, pick) =>
          Promise.resolve(
            teamId === 'team' &&
              userId === 'admin' &&
              models.some(
                ({ runtimeId, model }) => pick.runtimeId === runtimeId && pick.model === model,
              ),
          ),
      },
    ),
  )

  return {
    read: () => app.request('/'),
    put: (patch: unknown) =>
      app.request('/', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      }),
  }
}

test('advertises the version and lets an administrator set, pause, and clear the group', async () => {
  const { read, put } = harness()

  expect(fallbackModelsCapabilities()).toEqual({ equivalentFallbackModels: 1 })
  expect(await (await read()).json()).toEqual({ enabled: true, models: [] })
  expect(await (await put({ models })).json()).toEqual({ enabled: true, models })
  expect(await (await put({ enabled: false })).json()).toEqual({ enabled: false, models })
  expect(await (await put({ models: [] })).json()).toEqual({ enabled: false, models: [] })
})

test('refuses malformed, duplicated and inaccessible model choices without writing', async () => {
  const { read, put } = harness()

  for (const patch of [
    { enabled: false, models },
    { enabled: 'false' },
    { models: [models[0]] },
    { models: [models[0], models[0]] },
    { models: [...models, { runtimeId: 'foreign', model: 'unreachable' }] },
    { models: [...models, { runtimeId: 'third', model: 'missing' }] },
  ])
    expect((await put(patch)).status).toBe(400)

  expect(await (await read()).json()).toEqual({ enabled: true, models: [] })
})

test('members and non-human credentials cannot read or change the team settings', async () => {
  for (const auth of [
    { teamRole: 'EDITOR' },
    { teamRole: 'VIEWER' },
    { cliToken: { kind: 'cli' } },
    { agentRun: true },
  ] as Partial<TeamAuthVariables>[]) {
    const { read, put } = harness(auth)

    expect((await read()).status).toBe(403)
    expect((await put({ enabled: false })).status).toBe(403)
  }
})
