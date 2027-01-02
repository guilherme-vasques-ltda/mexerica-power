import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { createAutoCompactionRoutes } from './routes'
import { autoCompactionPatch, DEFAULT_AUTO_COMPACTION } from './settings'

import type { AutoCompaction } from './settings'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

function routes(auth: Partial<TeamAuthVariables> = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const teams = new Map<string, AutoCompaction>()

  app.onError(errorHandler)
  app.use('/:teamId/*', async (c, next) => {
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('teamId', c.req.param('teamId'))
    for (const [key, value] of Object.entries(auth))
      c.set(key as keyof TeamAuthVariables, value as never)
    await next()
  })
  app.route(
    '/:teamId',
    createAutoCompactionRoutes(
      async (c, next) => {
        if (c.get('teamRole') !== 'ADMINISTRATOR') throw new AppError(403, 'forbidden', 'Forbidden')
        await next()
      },
      {
        read: async (team) => teams.get(team) ?? DEFAULT_AUTO_COMPACTION,
        save: async (team, patch) => {
          const held = teams.get(team) ?? DEFAULT_AUTO_COMPACTION
          const { compactAtTokens, enabled = held.enabled } = patch
          const next =
            compactAtTokens === null
              ? { ...DEFAULT_AUTO_COMPACTION, enabled }
              : compactAtTokens === undefined
                ? { ...held, enabled }
                : { enabled, compactAtTokens, automatic: false }

          teams.set(team, next)

          return next
        },
      },
    ),
  )

  return {
    read: (team = 'one', query = '') => app.request(`/${team}${query}`),
    patch: (data: unknown) =>
      app.request('/one', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      }),
  }
}

test('returns defaults, saves only supplied fields and never updates another team', async () => {
  const { read, patch } = routes()

  expect(await (await read()).json()).toEqual({
    enabled: true,
    compactAtTokens: 300_000,
    automatic: true,
  })
  expect(await (await patch({ compactAtTokens: 80_000 })).json()).toEqual({
    enabled: true,
    compactAtTokens: 80_000,
    automatic: false,
  })
  expect(await (await patch({ enabled: false })).json()).toEqual({
    enabled: false,
    compactAtTokens: 80_000,
    automatic: false,
  })
  expect(await (await read('two')).json()).toEqual(DEFAULT_AUTO_COMPACTION)
})

test('requires a team administrator signed in as a person on both routes', async () => {
  for (const auth of [
    { teamRole: 'VIEWER' },
    { cliToken: { kind: 'cli' } },
    { agentRun: true },
  ] as Partial<TeamAuthVariables>[]) {
    const { read, patch } = routes(auth)

    expect((await read()).status).toBe(403)
    expect((await patch({ enabled: false })).status).toBe(403)
  }
})

test('rejects invalid types, steps, ranges and fields without mutating', async () => {
  const { read, patch } = routes()

  for (const compactAtTokens of [NaN, -1, 60_000, 90_000, 1_020_000, '300000']) {
    expect(autoCompactionPatch.safeParse({ compactAtTokens }).success).toBe(false)
    // JSON turns NaN into `null`, which means "restore the default".
    if (!Number.isNaN(compactAtTokens)) expect((await patch({ compactAtTokens })).status).toBe(400)
  }
  for (const value of [{}, { enabled: 1 }, { enabled: false, teamId: 'two' }])
    expect((await patch(value)).status).toBe(400)
  expect(await (await read()).json()).toEqual(DEFAULT_AUTO_COMPACTION)
})

test('names the price step of the model asked about', async () => {
  const { read } = routes()
  const asked = async (model: string) =>
    (await read('one', `?model=${encodeURIComponent(model)}`)).json()

  expect(await asked('openai/gpt-6.2-sol')).toEqual({
    ...DEFAULT_AUTO_COMPACTION,
    priceStep: { above: 272_000, compactAt: 240_000, minWindow: 272_001 },
  })
  expect(await asked('claude-opus-5-6')).toEqual(DEFAULT_AUTO_COMPACTION)
  expect((await read('one', `?model=${'m'.repeat(501)}`)).status).toBe(400)
})
