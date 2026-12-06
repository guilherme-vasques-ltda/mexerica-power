import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { registerTranscriptionAdminRoutes } from './admin-routes'
import { transcriptionQuotas } from './store'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AdminVars } from '@/routes/admin/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = `person_${randomBytes(6).toString('hex')}`
let enabled = true
const settings = () =>
  ({
    enabled,
    freeMinutes: 120,
    alertMinutes: null,
    translation: { freeChars: 1000 },
  }) as unknown as MexericaTranscriptionSettings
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

  test('sets the monthly characters apart from the minutes', async () => {
    expect((await call('PUT', person, { limitChars: 5000 })).body).toEqual({
      quota: { limitChars: 5000, source: 'admin' },
    })
    expect((await call('GET', person)).body).toMatchObject({
      usage: { limitMinutes: 120 },
      translation: { usedChars: 0, limitChars: 5000 },
    })
    expect((await call('PUT', person, { limitMinutes: 60 })).body).toEqual({
      quota: { limitMinutes: 60, limitChars: 5000, source: 'admin' },
    })
    expect((await call('PUT', person, {})).status).toBe(400)
    expect((await call('DELETE', person)).status).toBe(204)
  })
})
