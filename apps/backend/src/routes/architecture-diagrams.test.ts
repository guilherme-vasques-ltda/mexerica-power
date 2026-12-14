import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import { architectureDiagramsRoutes } from './architecture-diagrams'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ArchitectureDiagram } from '@/models'

const teamId = new ObjectId()
const _id = new ObjectId()
const updatedAt = new Date()
let stored: ArchitectureDiagram = {
  _id,
  teamId,
  createdAt: updatedAt,
  updatedAt,
  name: 'Orders',
  nodes: [],
  views: [{ id: 'one', name: 'Flow', edges: [] }],
}
const matches = (q: ArchitectureDiagram) => teamId.equals(q.teamId) && _id.equals(q._id)

useDb({
  db: () => ({
    collection: () => ({
      findOne: (q: ArchitectureDiagram) => (matches(q) ? stored : null),
      findOneAndUpdate: (
        q: ArchitectureDiagram,
        update: { $set: Partial<ArchitectureDiagram> },
      ) => {
        if (!matches(q) || q.updatedAt.getTime() !== stored.updatedAt.getTime()) return null
        stored = { ...stored, ...update.$set }

        return stored
      },
    }),
  }),
})

const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId', c.req.header('team') ?? teamId.toHexString())
  if (!c.req.header('readonly')) c.set('teamRole', 'EDITOR')
  await next()
})
app.route('/', architectureDiagramsRoutes)
const path = `/${_id.toHexString()}`
const write = (name: string, headers: Record<string, string> = {}) =>
  app.request(`${path}/ops`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ updatedAt, ops: [{ type: 'rename', name }] }),
  })

test('map stamps, permissions and competing writes use the same team and revision', async () => {
  expect(
    (await app.request(`${path}/stamp`, { headers: { team: new ObjectId().toHexString() } }))
      .status,
  ).toBe(404)
  expect((await write('blocked', { readonly: 'true' })).status).toBe(403)
  const results = await Promise.all([write('First'), write('Second')])

  expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
  const stamp = await app.request(`${path}/stamp`)

  expect(await stamp.json()).toEqual({ updatedAt: stored.updatedAt.toISOString() })
  expect(stored.updatedAt.getTime()).toBeGreaterThan(updatedAt.getTime())
  const stale = await app.request(path, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ updatedAt, name: 'old' }),
  })

  expect(stale.status).toBe(409)
  expect(stored.name).not.toBe('old')
})
