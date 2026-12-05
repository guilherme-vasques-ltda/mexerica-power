import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { registerTranscriptionAdminRoutes } from './admin-routes'
import { transcriptionLedger, transcriptionQuotas } from './store'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AdminVars } from '@/routes/admin/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = `person_${randomBytes(6).toString('hex')}`
let enabled = true
const settings = () =>
  ({ enabled, freeMinutes: 120, alertMinutes: null }) as unknown as MexericaTranscriptionSettings
const admin = new Hono<{ Variables: AdminVars }>()

registerTranscriptionAdminRoutes(admin, settings)
admin.onError(errorHandler)

const call = async (method: string, userId: string, body?: unknown) => {
  const response = await admin.request(`/mexerica-transcription/quotas/${userId}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()

  return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null }
}

describe.skipIf(!mongoEnabled)('the admin route for transcription limits', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionQuotas().deleteMany({ _id: person })
    await transcriptionLedger().deleteMany({ userId: person })
    await closeDb()
  })

  test('sets, reads and removes a person’s monthly minutes', async () => {
    expect((await call('GET', person)).body).toMatchObject({
      quota: null,
      usage: { usedMinutes: 0, limitMinutes: 120 },
    })
    expect((await call('PUT', person, { limitMinutes: 600 })).body).toEqual({
      quota: { limitMinutes: 600, source: 'admin' },
    })
    expect((await call('GET', person)).body).toMatchObject({
      quota: { limitMinutes: 600, source: 'admin' },
      usage: { limitMinutes: 600 },
    })
    for (const bad of [{ limitMinutes: -1 }, { limitMinutes: 1.5 }, { limitMinutes: 5, x: 1 }]) {
      expect((await call('PUT', person, bad)).status).toBe(400)
    }
    expect((await call('GET', 'a.b')).status).toBe(400)
    expect((await call('DELETE', person)).status).toBe(204)
    expect(await transcriptionQuotas().countDocuments({ _id: person })).toBe(0)
    enabled = false
    expect((await call('GET', person)).status).toBe(404)
    enabled = true
  })

  test('the commercial server reads the minutes past the free ones, a page at a time', async () => {
    const month = '2099-01'
    const at = new Date('2099-01-02T00:00:00Z')

    await transcriptionLedger().insertMany(
      ['a', 'b', 'c'].map((id) => ({
        _id: `${person}${id}`,
        userId: person,
        month,
        minutes: 3,
        at,
      })),
    )
    const read = async (query: string) => {
      const response = await admin.request(`/mexerica-transcription/ledger?${query}`)

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const first = await read(`month=${month}&limit=2`)

    expect(first.body).toEqual({
      entries: [
        { id: `${person}a`, userId: person, month, minutes: 3, at: at.toISOString() },
        { id: `${person}b`, userId: person, month, minutes: 3, at: at.toISOString() },
      ],
      next: `${person}b`,
    })
    expect((await read(`month=${month}&limit=2&after=${person}b`)).body).toMatchObject({
      entries: [{ id: `${person}c` }],
      next: null,
    })
    for (const bad of [
      'month=2099-13',
      'limit=5',
      `month=${month}&limit=0`,
      `month=${month}&x=1`,
    ]) {
      expect((await read(bad)).status).toBe(400)
    }
  })
})
