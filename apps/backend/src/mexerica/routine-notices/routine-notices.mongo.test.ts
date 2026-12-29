import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { useEmail } from '@/lib/test/doubles/email'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb, db } from '@/lib/db'
import { setupEmailOtpIndexes, verifyEmailOtp } from '@/lib/email-otp'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'

import { saveSilence } from '../silence/store'

import { deliverNextRoutineNotice } from './delivery'
import { createRoutineNoticeRoutes } from './routes'
import { queueRoutineNotice, routineNotices, setupRoutineNotices } from './store'

import type { SendEmailInput } from '@/lib/email'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const user = new ObjectId()
const anotherUser = new ObjectId()
const team = new ObjectId()
const trigger = new ObjectId()
const userId = user.toHexString()
const teamId = team.toHexString()
const triggerId = trigger.toHexString()
const sessionId = 'private-routine-run'
const path = `/${triggerId}`
const sent: SendEmailInput[] = []
let mailbox = ''
let providerFails = false
const existing = { jwt: config.auth.jwtSecret, devLog: config.email.devLogOtp }

useEmail({
  isEmailConfigured: () => true,
  sendEmail: async (message) => {
    if (providerFails) throw new Error('Email provider is down')
    sent.push(message)
  },
})

function app(who = userId, session = 'desktop-owner-session', agent = false) {
  const root = new Hono<{ Variables: TeamAuthVariables }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', who)
    c.set('teamId', teamId)
    c.set('sessionId', session)
    if (agent) c.set('agentRun', true)
    await next()
  })
  root.route('/', createRoutineNoticeRoutes())

  return root
}

function json(method: 'POST' | 'PUT', body: unknown) {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

async function prepare() {
  const view = (await (await app().request(path)).json()) as { destination: { key: string } }
  const destinationKey = view.destination.key

  expect((await app().request(`${path}/code`, json('POST', { destinationKey }))).status).toBe(200)
  expect(sent[0]?.to).toBe(mailbox)
  const code = /\b\d{6}\b/u.exec(sent[0]?.text ?? '')?.[0] ?? ''

  expect(code).toHaveLength(6)

  return { destinationKey, code }
}

async function enable() {
  const fields = await prepare()

  expect((await app().request(path, json('PUT', fields))).status).toBe(200)
  sent.length = 0
}

const enqueue = async () => {
  const slot = new Date(Date.now() + 100)

  await queueRoutineNotice(triggerId, sessionId, slot, slot)

  return slot
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('private routine notices', () => {
  beforeAll(async () => {
    await connectDb()
    await setupEmailOtpIndexes()
    await setupRoutineNotices()
    config.auth.jwtSecret = 'fixture-signing-secret-routine'
    config.email.devLogOtp = false
  })

  async function clear() {
    await routineNotices().deleteMany({ teamId })
    await agentTriggers().deleteMany({ _id: trigger })
    await agentConversations().deleteMany({ sessionId })
    await teams().deleteMany({ _id: team })
    await users().deleteMany({ _id: { $in: [user, anotherUser] } })
    await db().collection('mexerica_notice_silence_v1').deleteOne({ _id: user })
  }

  beforeEach(async () => {
    await clear()
    mailbox = `owner-${crypto.randomUUID()}@example.com`
    sent.length = 0
    providerFails = false
    const now = new Date()

    await users().insertMany([
      {
        _id: user,
        email: mailbox,
        language: 'en',
        signupSource: { via: 'oidc' },
        oidcID: 'fixture',
      },
      { _id: anotherUser, email: 'someone-else@example.com' },
    ] as never)
    await teams().insertOne({
      _id: team,
      ownerID: user,
      name: 'Example team',
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: user, role: 'ADMINISTRATOR', joinedAt: now },
        {
          userId: anotherUser,
          role: 'VIEWER',
          joinedAt: now,
        },
      ],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      userId,
      teamId,
      title: 'Private customer name',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      generalAccess: 'none',
      metadata: { source: 'app' },
    } as never)
    await agentTriggers().insertOne({
      _id: trigger,
      userId,
      teamId,
      name: 'Confidential invoices',
      targetSessionId: sessionId,
      enabled: true,
      triggerType: 'cron',
      cronExpression: '0 8 * * *',
      messageTemplate: 'Private customer details',
      createdAt: now,
      updatedAt: now,
    })
  })

  afterAll(async () => {
    await clear()
    Object.assign(config.auth, { jwtSecret: existing.jwt })
    Object.assign(config.email, { devLogOtp: existing.devLog })
    await closeDb()
  })

  test('only the owner in the app can ask for a code, and a signup label does not opt in', async () => {
    expect((await app(anotherUser.toHexString()).request(path)).status).toBe(404)
    expect((await app(userId, 'desktop-owner-session', true).request(path)).status).toBe(404)

    const notOptedIn = await enqueue()

    expect(await deliverNextRoutineNotice(notOptedIn)).toBe(false)
    expect(sent).toEqual([])
  })

  test('a routine verification code is one use, scoped to the owner session and not a sign-in code', async () => {
    const fields = await prepare()

    await expect(verifyEmailOtp(mailbox, fields.code)).rejects.toMatchObject({
      code: 'otp_invalid',
    })
    const wrongSession = await app(userId, 'other-desktop').request(path, json('PUT', fields))

    expect(wrongSession.status).toBe(400)
    expect((await app().request(path, json('PUT', fields))).status).toBe(200)
    expect((await app().request(path, json('PUT', fields))).status).toBe(400)
  })

  test('the ordinary trigger response omits private notice consent and destination data', async () => {
    await enable()
    const stored = (await agentTriggers().findOne({ _id: trigger }))!

    expect(stored.completionEmail).toBeDefined()
    expect(serializeTrigger(stored)).not.toHaveProperty('completionEmail')
    expect(serializeTrigger(stored)).not.toHaveProperty('completionEmailEpoch')
  })

  test('deduplicates a finished slot at queue entry and while two workers claim it', async () => {
    await enable()
    const slot = await enqueue()

    await queueRoutineNotice(triggerId, sessionId, slot, slot)
    await Promise.all([deliverNextRoutineNotice(slot), deliverNextRoutineNotice(slot)])
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe(mailbox)
    expect(sent[0]?.subject).toBe('Your routine is complete')
    expect(sent[0]?.html).not.toMatch(/Confidential|Private customer/)
    expect(sent[0]?.text).toContain('Open in Mexerica')
    expect(await (await app().request(path)).json()).toMatchObject({ active: true, latest: 'sent' })
  })

  test('changing the address after activation or withdrawing consent prevents delivery', async () => {
    await enable()
    const slot = await enqueue()

    await users().updateOne({ _id: user }, { $set: { email: 'other-owner@example.com' } })
    await deliverNextRoutineNotice(slot)
    expect(sent).toEqual([])
    expect(await (await app().request(path)).json()).toMatchObject({
      active: false,
      configured: true,
      latest: 'cancelled',
    })
    expect((await app().request(path, json('PUT', { destinationKey: null }))).status).toBe(200)
    expect(await agentTriggers().findOne({ _id: trigger })).not.toHaveProperty('completionEmail')
  })

  test('turning off notices invalidates an earlier verification code', async () => {
    const fields = await prepare()

    expect((await app().request(path, json('PUT', { destinationKey: null }))).status).toBe(200)
    expect((await app().request(path, json('PUT', fields))).status).toBe(400)
    expect(await agentTriggers().findOne({ _id: trigger })).not.toHaveProperty('completionEmail')
  })

  test('changing the account email after requesting the code requires a new code', async () => {
    const fields = await prepare()

    await users().updateOne({ _id: user }, { $set: { email: 'another-address@example.com' } })
    expect((await app().request(path, json('PUT', fields))).status).toBe(404)
    expect(await agentTriggers().findOne({ _id: trigger })).not.toHaveProperty('completionEmail')
  })

  test('a newly shared conversation cannot deliver the pending private notice', async () => {
    await enable()
    const slot = await enqueue()

    await agentConversations().updateOne(
      { sessionId },
      { $set: { generalAccess: 'view' } as never },
    )
    await deliverNextRoutineNotice(slot)
    expect(sent).toEqual([])
  })

  test('timed silence defers delivery and provider failure appears in the app without retry', async () => {
    await enable()
    const slot = await enqueue()

    await saveSilence(userId, { choice: 'one_hour', timeZone: 'UTC' }, slot)
    await deliverNextRoutineNotice(slot)
    expect(sent).toEqual([])
    expect(await (await app().request(path)).json()).toMatchObject({ latest: 'queued' })

    providerFails = true
    expect(await deliverNextRoutineNotice(new Date(slot.getTime() + 3_600_001))).toBe(true)
    expect(await (await app().request(path)).json()).toMatchObject({ latest: 'failed' })
    providerFails = false
    expect(await deliverNextRoutineNotice(new Date(slot.getTime() + 4_000_000))).toBe(false)
    expect(sent).toEqual([])
  })
})
