import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { createResponseStyleRoutes } from './routes'

import type { EffectiveResponseStyle, ResponseStylePatch } from './style'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

function routes(auth: Partial<TeamAuthVariables> = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const saved: [string, ResponseStylePatch][] = []

  app.onError(errorHandler)
  app.use('/:teamId/*', async (c, next) => {
    c.set('teamRole', 'EDITOR')
    c.set('teamId', c.req.param('teamId'))
    for (const [key, value] of Object.entries(auth))
      c.set(key as keyof TeamAuthVariables, value as never)
    await next()
  })
  app.route(
    '/:teamId',
    createResponseStyleRoutes(
      async (c, next) => {
        if (c.get('teamRole') === 'VIEWER') throw new AppError(403, 'forbidden', 'Forbidden')
        await next()
      },
      {
        save: async (team, patch) => {
          saved.push([team, patch])

          return {
            text: 'text' in patch && patch.text ? patch.text : 'default',
            maxChars: 1_200,
            isDefault: !('text' in patch && patch.text),
          } satisfies EffectiveResponseStyle
        },
      },
    ),
  )

  return {
    saved,
    patch: (data: unknown) =>
      app.request('/one', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      }),
  }
}

test('saves a normalized text and restores the default', async () => {
  const { patch, saved } = routes()

  expect(await (await patch({ text: '  Be   brief. ' })).json()).toMatchObject({
    text: 'Be brief.',
    isDefault: false,
  })
  expect(await (await patch({ reset: true })).json()).toMatchObject({ isDefault: true })
  expect(saved).toEqual([
    ['one', { text: 'Be brief.' }],
    ['one', { reset: true }],
  ])
})

test('rejects a text over the limit and unknown bodies without saving', async () => {
  const { patch, saved } = routes()

  expect((await patch({ text: 'a'.repeat(1_201) })).status).toBe(400)
  expect((await patch({ text: 'x', extra: true })).status).toBe(400)
  expect((await patch({})).status).toBe(400)
  expect(saved).toEqual([])
})

test('a viewer, a CLI key and an agent run cannot edit', async () => {
  for (const auth of [
    { teamRole: 'VIEWER' },
    { cliToken: 'k' },
    { agentRun: { sessionId: 's' } },
  ] as Partial<TeamAuthVariables>[]) {
    const { patch, saved } = routes(auth)

    expect((await patch({ text: 'x' })).status).toBe(403)
    expect(saved).toEqual([])
  }
})
