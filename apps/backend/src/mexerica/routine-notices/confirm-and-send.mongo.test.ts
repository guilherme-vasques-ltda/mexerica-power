import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { closeDb, connectDb, db } from '@/lib/db'
import { setupEmailOtpIndexes } from '@/lib/email-otp'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'

import { recordLateGoodRuns } from '../turn-late-end'

import { DAILY_NOTICES, drainRoutineNotices } from './delivery'
import { conversationLandingRoutes } from './landing'
import { createRoutineNoticeRoutes } from './routes'
import { queueRoutineNotice, routineNotices, setupRoutineNotices } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Mail = { to: string[]; subject: string; html: string; text: string; key: string | null }

let user = new ObjectId()
const team = new ObjectId()
const trigger = new ObjectId()
const otherTrigger = new ObjectId()
let userId = user.toHexString()
const teamId = team.toHexString()
const triggerId = trigger.toHexString()
const sessionId = 'private-routine-mail'
const mails: Mail[] = []
let answer = 200
let asked = 0
let mailbox = ''
const realFetch = globalThis.fetch
const before = {
  jwt: config.auth.jwtSecret,
  base: config.auth.publicBaseUrl,
  email: { ...config.email },
}

/** The provider, answering over HTTP on this machine, so the real sender runs whole. */
const provider = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request) => {
    asked += 1
    if (answer !== 200) return Response.json({ message: 'refused' }, { status: answer })
    const body = (await request.json()) as Omit<Mail, 'key'>

    mails.push({ ...body, key: request.headers.get('idempotency-key') })

    return Response.json({ id: crypto.randomUUID() })
  },
})

const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('userId', userId)
  c.set('teamId', teamId)
  c.set('sessionId', 'desktop')
  await next()
})
app.route('/', createRoutineNoticeRoutes())

const send = (method: 'POST' | 'PUT', path: string, body: unknown) =>
  app.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const view = async () =>
  (await (await app.request(`/${triggerId}`)).json()) as {
    active: boolean
    latest: string | null
    destination: { key: string } | null
  }

async function codeFor(id = triggerId) {
  const destinationKey = (await view()).destination!.key

  expect((await send('POST', `/${id}/code`, { destinationKey })).status).toBe(200)
  const code = /\b\d{6}\b/u.exec(mails.at(-1)?.text ?? '')![0]

  return { destinationKey, code }
}

async function activate() {
  expect((await send('PUT', `/${triggerId}`, await codeFor())).status).toBe(200)
  mails.length = 0
}

const finish = async (slot = new Date(Date.now() + 5)) => {
  await queueRoutineNotice(triggerId, sessionId, slot)
  await Bun.sleep(5)
  await drainRoutineNotices()
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('confirming and sending a routine notice', () => {
  async function clear() {
    await routineNotices().deleteMany({ teamId })
    await agentTriggers().deleteMany({ _id: { $in: [trigger, otherTrigger] } })
    await agentConversations().deleteMany({ sessionId })
    await teams().deleteMany({ _id: team })
    await users().deleteMany({ _id: user })
  }

  beforeAll(async () => {
    await connectDb()
    await setupEmailOtpIndexes()
    await setupRoutineNotices()
    config.auth.jwtSecret = 'fixture-signing-secret-mail'
    config.auth.publicBaseUrl = 'https://api.example.test'
    Object.assign(config.email, {
      devLogOtp: false,
      resendApiKey: 'fixture',
      from: 'Mexerica <notices@example.test>',
    })
    globalThis.fetch = ((input: string | Request, init?: RequestInit) =>
      realFetch(
        input === 'https://api.resend.com/emails' ? provider.url : input,
        init,
      )) as typeof fetch
  })

  beforeEach(async () => {
    await clear()
    // The daily limit is counted per person, so each test has its own.
    user = new ObjectId()
    userId = user.toHexString()
    mails.length = 0
    answer = 200
    mailbox = `owner-${crypto.randomUUID()}@example.com`
    const now = new Date()

    await users().insertOne({ _id: user, email: mailbox, language: 'pt-BR' } as never)
    await teams().insertOne({
      _id: team,
      ownerID: user,
      name: 'Example team',
      createdAt: now,
      updatedAt: now,
      members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: now }],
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
    await agentTriggers().insertMany(
      [trigger, otherTrigger].map((_id) => ({
        _id,
        userId,
        teamId,
        name: 'Confidential invoices',
        targetSessionId: sessionId,
        enabled: true,
        triggerType: 'cron' as const,
        cronExpression: '0 8 * * *',
        messageTemplate: 'Private customer details',
        createdAt: now,
        updatedAt: now,
      })),
    )
  })

  afterAll(async () => {
    await clear()
    globalThis.fetch = realFetch
    await provider.stop(true)
    Object.assign(config.auth, { jwtSecret: before.jwt, publicBaseUrl: before.base })
    Object.assign(config.email, before.email)
    await closeDb()
  })

  test('the message links to a web page that opens the conversation in every app', async () => {
    await activate()
    await finish()

    expect(mails).toHaveLength(1)
    const [mail] = mails as [Mail]
    const page = `https://api.example.test/open/teams/${teamId}/agent/${sessionId}`

    expect(mail.to).toEqual([mailbox])
    expect(mail.key).toStartWith(`routine-completion-${triggerId}-`)
    // Mail readers drop links that are not web addresses.
    expect(/href="([^"]+)"/u.exec(mail.html)?.[1]).toBe(page)
    expect(mail.text).toContain(page)
    expect(JSON.stringify(mail)).not.toMatch(/Confidential|Private customer|Example team/u)

    const opened = new Hono().route('/open', conversationLandingRoutes)
    const html = await (await opened.request(new URL(page).pathname)).text()
    const link = new URL(/href="(mexerica:[^"]+)"/u.exec(html)![1]!.replaceAll('&amp;', '&'))
    const path = `/teams/${teamId}/agent/${sessionId}`

    expect(link.host).toBe('open')
    expect([...link.searchParams]).toEqual([
      ['url', `https://web.mexerica.app${path}`],
      ['path', path],
    ])
    expect(html).toContain(`location.href = ${JSON.stringify(link.href)}`)
    expect((await opened.request('/open/teams/nope/agent/x')).status).toBe(404)
    expect((await opened.request(`/open/teams/${teamId}/agent/%22%3E%3Cscript%3E`)).status).toBe(
      404,
    )
  })

  test('a code answers to one routine, five guesses and ten minutes', async () => {
    const fields = await codeFor()
    const wrong = { ...fields, code: fields.code === '000000' ? '111111' : '000000' }

    expect((await send('PUT', `/${otherTrigger.toHexString()}`, fields)).status).toBe(400)
    for (let guess = 0; guess < 5; guess++)
      expect((await send('PUT', `/${triggerId}`, wrong)).status).toBe(400)
    expect((await send('PUT', `/${triggerId}`, fields)).status).toBe(429)
    expect((await view()).active).toBe(false)

    const otps = db().collection('email_otps')

    await otps.updateMany({ scope: { $regex: triggerId } }, { $set: { attempts: 0 } })
    await otps.updateMany({ scope: { $regex: triggerId } }, { $set: { expiresAt: new Date(0) } })
    expect((await send('PUT', `/${triggerId}`, fields)).status).toBe(400)
    expect((await view()).active).toBe(false)
  })

  test('two confirmations with one code turn the notice on once', async () => {
    const fields = await codeFor()
    const answers = await Promise.all(
      [1, 2, 3].map(async () => (await send('PUT', `/${triggerId}`, fields)).status),
    )

    expect(answers.toSorted((a, b) => a - b)).toEqual([200, 400, 400])
    expect((await view()).active).toBe(true)
  })

  test.each<[string, () => Promise<unknown>]>([
    ['the owner left the team', () => teams().updateOne({ _id: team }, { $set: { members: [] } })],
    [
      'the routine was turned off',
      () => agentTriggers().updateOne({ _id: trigger }, { $set: { enabled: false } }),
    ],
    ['the routine was deleted', () => agentTriggers().deleteOne({ _id: trigger })],
    ['the conversation was deleted', () => agentConversations().deleteOne({ sessionId })],
  ])('nothing leaves when %s after the run ended', async (_reason, change) => {
    await activate()
    const slot = new Date(Date.now() + 5)

    await queueRoutineNotice(triggerId, sessionId, slot)
    await change()
    await Bun.sleep(5)
    await drainRoutineNotices()
    expect(mails).toEqual([])
    expect(await routineNotices().findOne({ triggerId })).toMatchObject({ state: 'cancelled' })
  })

  test('a provider that asks to slow down only delays the notice', async () => {
    await activate()
    answer = 429
    await finish()
    expect(await view()).toMatchObject({ latest: 'queued' })

    answer = 200
    await routineNotices().updateMany({ triggerId }, { $set: { dueAt: new Date() } })
    await drainRoutineNotices()
    expect(mails).toHaveLength(1)
    expect(await view()).toMatchObject({ latest: 'sent' })
  })

  const queueMany = async (count: number) => {
    const from = Date.now() + 5

    for (let i = 0; i < count; i++)
      await queueRoutineNotice(triggerId, sessionId, new Date(from + i), new Date())
  }

  test('a provider that asks to slow down ends the round', async () => {
    await activate()
    await queueMany(3)
    answer = 429
    asked = 0
    await drainRoutineNotices()
    expect(asked).toBe(1)
    expect(await routineNotices().countDocuments({ triggerId, state: 'queued' })).toBe(3)
  })

  test('one person gets a limited number of notices a day, whoever sends them', async () => {
    await activate()
    await queueMany(DAILY_NOTICES + 4)
    await Promise.all([drainRoutineNotices(), drainRoutineNotices(), drainRoutineNotices()])
    await drainRoutineNotices()
    expect(mails).toHaveLength(DAILY_NOTICES)
    expect(await routineNotices().countDocuments({ triggerId, state: 'limited' })).toBe(4)
    expect(await view()).toMatchObject({ active: true, latest: 'limited' })
  })

  test('a server can turn the notices off and keep sending codes', async () => {
    await activate()
    config.mexericaRoutineEmails = false
    try {
      await finish()
      expect(mails).toEqual([])
      expect((await view()).destination).toBeNull()
    } finally {
      config.mexericaRoutineEmails = true
    }
  })

  test('a notice caught by a restart is shown as failed and never sent twice', async () => {
    await activate()
    const slot = new Date(Date.now() + 5)

    await queueRoutineNotice(triggerId, sessionId, slot)
    await routineNotices().updateMany(
      { triggerId },
      { $set: { state: 'sending', dueAt: new Date(Date.now() - 600_000) } },
    )
    await drainRoutineNotices()
    await queueRoutineNotice(triggerId, sessionId, slot)
    await drainRoutineNotices()
    expect(mails).toEqual([])
    expect(await view()).toMatchObject({ latest: 'failed' })
  })

  test('a run that ended after its connection dropped still tells the owner', async () => {
    await activate()
    const scheduledFor = new Date(Date.now() + 60_000).toISOString()

    sessionsByConversation.set(`${teamId}:${sessionId}`, {
      reattached: Promise.resolve(true),
      openabSessionId: 'runtime',
      client: {
        onSessionUpdate: () => () => {},
        onClosed: () => () => {},
        onRetired: () => () => {},
        getSessionExecutionState: () =>
          Promise.resolve({
            state: 'idle',
            lastOutcome: { kind: 'completed', stopReason: 'end_turn' },
          }),
      },
    } as never)
    try {
      await recordLateGoodRuns({ teamId, targetSessionId: sessionId }, [
        {
          id: crypto.randomUUID(),
          source: 'agent.resource',
          scheduledFor,
          scheduledTriggerId: triggerId,
          receivedAt: scheduledFor,
          metadata: { sender: { id: `${TRIGGER_SENDER_PREFIX}${triggerId}` } },
        } as never,
      ])
    } finally {
      sessionsByConversation.delete(`${teamId}:${sessionId}`)
    }
    await Bun.sleep(5)
    await drainRoutineNotices()
    expect(mails).toHaveLength(1)
  })
})
