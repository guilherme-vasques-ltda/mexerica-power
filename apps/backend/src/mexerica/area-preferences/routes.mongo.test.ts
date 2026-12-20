import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { createAreaPreferenceRoutes } from '@/routes/mexerica-areas'

import { eraseAccountAreaPreferences, personalAreaEnabled } from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ana = new ObjectId()
const bia = new ObjectId()
const people = [ana, bia]

function server() {
  const app = new Hono()

  app.onError(errorHandler)
  app.route('/mexerica-areas', createAreaPreferenceRoutes())

  return app
}

describe.skipIf(!hasMongo)('area switches with real sessions and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_area_preferences_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    const now = new Date()

    await users().insertMany(
      people.map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.test`,
        name: 'Sample person',
        username: _id.toHexString(),
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: { $in: people.map((id) => id.toHexString()) } })
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function signIn(user: ObjectId, app = server()) {
    const token = await createUserSession(user.toHexString())

    return async (body?: unknown) => {
      const response = await app.request('/mexerica-areas', {
        method: body === undefined ? 'GET' : 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

      return { status: response.status, json: (await response.json()) as Record<string, unknown> }
    }
  }

  test('each person keeps their own choice, unknown keys included, across a restart', async () => {
    const mine = await signIn(ana)
    const theirs = await signIn(bia)

    expect(await mine()).toEqual({ status: 200, json: { version: 1, hidden: [] } })
    expect((await mine({ hidden: ['people', 'future-area', 'people'] })).json).toEqual({
      version: 1,
      hidden: ['people', 'future-area'],
    })
    expect((await theirs()).json.hidden).toEqual([])
    expect(await personalAreaEnabled({ userId: ana.toHexString() }, 'people')).toBe(false)
    expect(await personalAreaEnabled({ userId: ana.toHexString() }, 'notes')).toBe(true)
    expect(await personalAreaEnabled({ userId: bia.toHexString() }, 'people')).toBe(true)
    const again = await signIn(ana, server())

    expect((await again()).json.hidden).toEqual(['people', 'future-area'])
    expect((await again({ hidden: [] })).json.hidden).toEqual([])
    expect(await db().collection('mexerica_area_preferences_v1').countDocuments({ _id: ana })).toBe(
      0,
    )
  })

  test('refuses malformed choices and anyone without a session', async () => {
    const mine = await signIn(ana)

    for (const body of [
      {},
      { hidden: 'people' },
      { hidden: ['x'.repeat(33)] },
      { hidden: [], more: 1 },
    ])
      expect((await mine(body)).status).toBe(400)
    expect(
      (await mine({ hidden: Array.from({ length: 21 }, (_, i) => `a${String(i)}`) })).status,
    ).toBe(400)
    expect((await server().request('/mexerica-areas')).status).toBe(401)
  })

  test('an erased account keeps nothing and cannot write again', async () => {
    const theirs = await signIn(bia)

    await theirs({ hidden: ['notes'] })
    await eraseAccountAreaPreferences(bia.toHexString())
    expect((await theirs()).json.hidden).toEqual([])
    expect((await theirs({ hidden: ['notes'] })).status).toBe(404)
    expect(await db().collection('mexerica_area_preferences_v1').countDocuments({ _id: bia })).toBe(
      0,
    )
  })
})
