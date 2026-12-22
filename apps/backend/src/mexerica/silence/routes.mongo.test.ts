import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { createSilenceRoutes } from '@/routes/mexerica-silence'

import { eraseAccountSilence, saveSilence, silencedUntilOf } from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ana = new ObjectId()
const bia = new ObjectId()
const timeZone = 'America/Sao_Paulo'
const rows = () => db().collection('mexerica_notice_silence_v1')

describe.skipIf(!hasMongo)('silence with real sessions and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_silence_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    const now = new Date()

    await users().insertMany(
      [ana, bia].map((_id) => ({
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
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function device(user: ObjectId) {
    const app = new Hono()

    app.onError(errorHandler)
    app.route('/mexerica-silence', createSilenceRoutes())
    const token = await createUserSession(user.toHexString())

    return async (body?: unknown) => {
      const response = await app.request('/mexerica-silence', {
        method: body === undefined ? 'GET' : 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

      return { status: response.status, json: (await response.json()) as Record<string, unknown> }
    }
  }

  test('one choice reaches every device of the person and nobody else', async () => {
    const desktop = await device(ana)
    const phone = await device(ana)
    const other = await device(bia)

    expect(await phone()).toEqual({ status: 200, json: { version: 1, silencedUntil: null } })
    const before = Date.now()
    const saved = (await desktop({ choice: 'one_hour', timeZone })).json.silencedUntil as string

    expect(Date.parse(saved) - before).toBeGreaterThanOrEqual(3_600_000)
    expect(Date.parse(saved) - before).toBeLessThan(3_660_000)
    expect((await phone()).json.silencedUntil).toBe(saved)
    expect((await other()).json.silencedUntil).toBeNull()
    expect((await phone({ choice: 'off', timeZone })).json.silencedUntil).toBeNull()
    expect((await desktop()).json.silencedUntil).toBeNull()
    expect(await rows().countDocuments({ _id: ana })).toBe(0)
  })

  test('two devices choosing at once leave one whole choice', async () => {
    const [desktop, phone] = [await device(ana), await device(ana)]
    const replies = await Promise.all([
      desktop({ choice: 'two_hours', timeZone }),
      phone({ choice: 'manual', timeZone }),
    ])

    expect(replies.map((reply) => reply.status)).toEqual([200, 200])
    expect(replies.map((reply) => reply.json.silencedUntil)).toContain(
      (await desktop()).json.silencedUntil,
    )
    expect(await rows().countDocuments({ _id: ana })).toBe(1)
  })

  test('a silence that ended reads as off without anything cleaning it', async () => {
    const id = ana.toHexString()
    const start = new Date('2026-12-22T12:00:00Z')

    await saveSilence(id, { choice: 'one_hour', timeZone }, start)
    expect(await silencedUntilOf(id, new Date('2026-12-22T12:59:59Z'))).not.toBeNull()
    expect(await silencedUntilOf(id, new Date('2026-12-22T13:00:00Z'))).toBeNull()
  })

  test('refuses what is not a choice and anyone without a session', async () => {
    const mine = await device(ana)

    for (const body of [
      {},
      { choice: 'forever', timeZone },
      { choice: 'morning' },
      { choice: 'morning', timeZone: 'Mars/Base' },
      { choice: 'manual', timeZone, silencedUntil: '2030-01-01T00:00:00Z' },
    ])
      expect((await mine(body)).status).toBe(400)
    const app = new Hono()

    app.onError(errorHandler)
    app.route('/mexerica-silence', createSilenceRoutes())
    expect((await app.request('/mexerica-silence')).status).toBe(401)
  })

  test('an erased account keeps nothing and cannot write again', async () => {
    const theirs = await device(bia)

    await theirs({ choice: 'manual', timeZone })
    await eraseAccountSilence(bia.toHexString())
    expect((await theirs()).json.silencedUntil).toBeNull()
    expect((await theirs({ choice: 'manual', timeZone })).status).toBe(404)
    expect(await rows().countDocuments({ _id: bia })).toBe(0)
  })
})
