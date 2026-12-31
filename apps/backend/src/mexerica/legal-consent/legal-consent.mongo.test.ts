import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { requireAuth } from '@/middleware/auth'
import { auth } from '@/routes/auth'

import { LEGAL_PRIVACY_VERSION, LEGAL_TERMS_VERSION } from './store'

import type { LegalConsentStatus } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('legal consent HTTP contract with MongoDB', () => {
  const id = new ObjectId()
  const app = new Hono()
  const aiConsent = { accepted: true, version: 'ai-test-version', updatedAt: new Date() }
  let sessionToken = ''

  app.onError(errorHandler)
  app.route('/auth', auth)
  app.get('/workspace', requireAuth, (c) => c.json({ ok: true }))
  app.get('/health/live', (c) => c.json({ ok: true }))

  beforeAll(async () => {
    await connectDb()
    await users().insertOne({
      _id: id,
      email: `legal-${id.toHexString()}@example.test`,
      name: 'Test account',
      username: `legal-${id.toHexString()}`,
      avatarURL: '',
      language: 'pt-BR',
      aiConsent,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    sessionToken = await createUserSession(id.toHexString())
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: id.toHexString() })
    await users().deleteOne({ _id: id })
    await closeDb()
  })

  function request(
    path: string,
    options: { current?: boolean; body?: unknown; token?: string } = {},
  ) {
    return app.request(path, {
      method: options.body === undefined ? 'GET' : 'PUT',
      headers: {
        Authorization: `Bearer ${options.token ?? sessionToken}`,
        ...(options.current && { 'x-mexerica-legal-consent': '1' }),
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  }

  test('one request reads the account once', async () => {
    const collection = users()
    const read = spyOn(Object.getPrototypeOf(collection) as typeof collection, 'findOne')

    try {
      expect((await request('/workspace', { current: true })).status).toBe(403)
      const reads = read.mock.contexts.filter(
        (asked) => (asked as typeof collection).collectionName === 'users',
      )

      expect(reads).toHaveLength(1)
    } finally {
      read.mockRestore()
    }
  })

  test('keeps old clients and account routes working while enforcing current receipts', async () => {
    expect((await app.request('/health/live')).status).toBe(200)
    expect((await app.request('/auth/legal-consent')).status).toBe(401)
    expect((await request('/auth/legal-consent', { token: signNuphosToken(id, 60) })).status).toBe(
      403,
    )
    expect((await request('/auth/me', { current: true })).status).toBe(200)
    expect((await request('/auth/legal-consent/document/other', { current: true })).status).toBe(
      400,
    )
    expect((await request('/workspace')).status).toBe(200)
    expect((await request('/workspace', { current: true })).status).toBe(403)
    const status = await request('/auth/legal-consent', { current: true })

    expect(status.status).toBe(200)
    expect(((await status.json()) as LegalConsentStatus).allAccepted).toBe(false)
    expect(
      (
        await request('/auth/legal-consent', {
          current: true,
          body: { terms: { version: '2026-12-28.2', accepted: true } },
        })
      ).status,
    ).toBe(400)

    const terms = { terms: { version: LEGAL_TERMS_VERSION, accepted: true } }
    const privacy = { privacy: { version: LEGAL_PRIVACY_VERSION, accepted: true } }
    const put = (body: unknown) => request('/auth/legal-consent', { current: true, body })
    const [a, b] = await Promise.all([put(terms), put(privacy)])

    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    const stored = await users().findOne({ _id: id })

    expect(stored?.aiConsent).toEqual(aiConsent)
    expect(stored?.legalConsent?.terms?.acceptedAt).toBeInstanceOf(Date)
    expect(stored?.legalConsent?.privacy?.acceptedAt).toBeInstanceOf(Date)
    expect((await request('/workspace', { current: true })).status).toBe(200)
    const repeat = (await (await put(terms)).json()) as LegalConsentStatus

    expect(repeat.terms.acceptedAt).toBe(
      stored?.legalConsent?.terms?.acceptedAt?.toISOString() ?? null,
    )
    expect(repeat.allAccepted).toBe(true)

    expect((await put({ terms: { version: LEGAL_TERMS_VERSION, accepted: false } })).status).toBe(
      200,
    )
    const declined = await users().findOne({ _id: id })

    expect(declined?.legalConsent?.terms?.accepted).toBe(false)
    expect(declined?.legalConsent?.terms?.acceptedAt).toBeUndefined()
    expect(declined?.legalConsent?.privacy?.acceptedAt).toEqual(
      stored?.legalConsent?.privacy?.acceptedAt,
    )
    expect((await put(terms)).status).toBe(200)

    await users().updateOne(
      { _id: id },
      { $set: { 'legalConsent.privacy.version': '2026-12-28.2' } },
    )
    expect((await request('/workspace', { current: true })).status).toBe(403)
    expect((await request('/workspace')).status).toBe(200)
  })
})
