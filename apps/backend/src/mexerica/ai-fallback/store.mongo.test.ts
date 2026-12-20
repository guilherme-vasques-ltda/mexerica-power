import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { runtimeFallbackRoutes } from '@/routes/runtime-fallback'

import { eraseFallbackSettings, readFallbackSettings, saveFallbackSettings } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const teamId = new ObjectId().toHexString()
const otherTeamId = new ObjectId().toHexString()
const models = [
  { runtimeId: 'first', model: 'model-1' },
  { runtimeId: 'second', model: 'model-2' },
]

if (process.env.TEST_MONGODB_URI) {
  beforeAll(connectDb)
  afterAll(async () => {
    const database = await connectDb()

    await database.collection('team_runtime_fallbacks').deleteMany({ teamId: new ObjectId(teamId) })
    await eraseFallbackSettings(teamId)
    await eraseFallbackSettings(otherTeamId)
    await closeDb()
  })
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'old Desktop can read, write and clear the order without touching the new group',
  async () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('teamRole', 'ADMINISTRATOR')
      c.set('userId', 'admin')
      await next()
    })
    app.route('/runtime-fallbacks', runtimeFallbackRoutes)
    const put = (fallbackRuntimeId: string | null) =>
      app.request('/runtime-fallbacks/first', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fallbackRuntimeId }),
      })
    const read = async () => (await app.request('/runtime-fallbacks')).json()

    expect(await readFallbackSettings(teamId)).toEqual({ enabled: true, models: [] })
    await saveFallbackSettings(teamId, { models })
    await saveFallbackSettings(teamId, { enabled: false })
    await saveFallbackSettings(otherTeamId, { enabled: false })
    expect(await (await put('second')).json()).toEqual({
      runtimeId: 'first',
      fallbackRuntimeId: 'second',
    })
    expect(await read()).toEqual({ fallbacks: { first: 'second' } })
    expect((await put(null)).status).toBe(200)
    expect(await read()).toEqual({ fallbacks: {} })
    expect(await readFallbackSettings(teamId)).toEqual({ enabled: false, models })
    await eraseFallbackSettings(teamId)
    expect(await readFallbackSettings(teamId)).toEqual({ enabled: true, models: [] })
    expect(await readFallbackSettings(otherTeamId)).toEqual({ enabled: false, models: [] })
  },
)
