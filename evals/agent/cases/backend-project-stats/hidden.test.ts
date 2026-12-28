import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { createProjectRoutes } from '@/mexerica/projects/routes'

import type { ProjectDoc } from '@/mexerica/projects/schema'
import type { TeamAuthVariables } from '@/middleware/auth'

const id = '3f2b8c1e-5a4d-4c7b-9e21-6d0f8a7b1c2d'
const doc = {
  _id: id,
  teamId: 'team-1',
  name: 'Feira',
  folder: 'feira',
  repos: [
    { fullName: 'pomar/guia', branch: 'main' },
    { fullName: 'pomar/mapa', branch: 'main' },
  ],
  instructions: '',
  visibility: 'private',
  createdBy: 'ana',
  revision: 1,
  createdAt: new Date('2026-12-01T18:00:00Z'),
  updatedAt: new Date('2026-12-01T18:00:00Z'),
} as unknown as ProjectDoc

function appFor(userId: string) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', 'team-1')
    c.set('userId', userId)
    c.set('teamRole', 'EDITOR')
    await next()
  })
  app.route(
    '/',
    createProjectRoutes({
      store: {
        get: async (_team: string, wanted: string) => (wanted === id ? doc : null),
        list: async () => [doc],
      } as never,
      memberIds: async () => ['ana', 'bia'],
      now: () => new Date('2026-12-12T17:00:00Z'),
    }),
  )

  return app
}

test('counts repositories and whole days with the injected clock', async () => {
  const res = await appFor('ana').request(`/${id}/stats`)

  expect(res.status).toBe(200)
  await expect(res.json()).resolves.toEqual({ stats: { repos: 2, ageDays: 10 } })
})

test('someone who cannot see the project cannot read its stats', async () => {
  const [stats, project] = await Promise.all(
    [`/${id}/stats`, `/${id}`].map((path) => appFor('bia').request(path)),
  )

  expect(project!.status).toBe(404)
  expect(stats!.status).toBe(project!.status)
})
