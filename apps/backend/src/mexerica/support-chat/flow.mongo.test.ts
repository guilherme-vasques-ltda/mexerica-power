// The whole path against a real MongoDB, with two made-up people, one operator, a colleague who may
// not answer, and the mail provider simulated at its HTTP address: nothing leaves this machine.
import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { errorHandler } from '@/lib/errors'
import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { NOW, setup, signedRequest } from '../gestao/app-test-support'
import { gestaoAudit, recordGestaoEntry } from '../gestao/audit'
import { CONFIRMATION_TTL_MS, confirmations, takeConfirmation } from '../gestao/confirmations'
import { gestaoOperators, grantOperator } from '../gestao/operators'
import { createSupportTicketRoutes } from '../support-tickets/routes'
import { mongoSupportReportStore, supportQuotas } from '../support-tickets/store'
import { SUPPORT_TICKET_DATA } from '../team-data/support-ticket-data'

import { TICKETS_PER_DAY } from './allowance'
import { sendNotice, SENDING_TIMEOUT_MS } from './notice'
import { ticketOperations } from './operations'
import { expireSupportConversations, retentionCutoff } from './retention'
import { createSupportChatRoutes } from './routes'
import { addMessage, findTicket, supportMessages, supportTickets } from './store'

import type { SupportTicket } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const ANA = new ObjectId()
const BIA = new ObjectId()
const STAFF = new ObjectId()
const KEY_ID = 'passkey-1'
const TYPED = 'hunter2secret'
const TEAM = `t-${randomBytes(5).toString('hex')}`
const OPERATOR = randomBytes(32).toString('base64url')
const VIEWER = randomBytes(32).toString('base64url')
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

type Mail = { key: string | null; to: string[]; subject: string; text: string; html: string }
type Ticket = {
  id: string
  title: string
  status: string
  unread?: boolean
  waiting?: boolean
  account?: { id: string; email: string; name: string }
  messages: {
    id: string
    from: string
    text: string
    operatorId?: string
    email?: { state: string; reason?: string }
  }[]
}

const mails: Mail[] = []
let provider: () => Response | Promise<Response> = () => Response.json({ id: 'mail' })
const realFetch = globalThis.fetch
const realEmail = { ...config.email }
const realTickets = { ...config.mexericaSupportTickets }
const realGestao = { ...config.mexericaGestao }
let clock = NOW

function person(userId: ObjectId, extra: Record<string, unknown> = {}) {
  const root = new Hono<{ Variables: AuthVariables }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', userId.toHexString())
    c.set('sessionId', 'web')
    for (const [key, value] of Object.entries(extra)) c.set(key as never, value as never)
    await next()
  })
  root.route('/', createSupportChatRoutes({ now: () => clock }))

  return {
    get: (path: string) => root.request(`/mexerica-support${path}`),
    post: (path: string, body: unknown = {}) =>
      root.request(`/mexerica-support${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  }
}

const read = async (response: Response | Promise<Response>) =>
  (await (await response).json()) as Ticket
const open = (who: ObjectId, text: string, clientId: string = randomUUID()) =>
  read(person(who).post('/tickets', { clientId, text, platform: 'macos' }))

const signature = (ok: boolean) =>
  (() =>
    Promise.resolve({
      verified: ok,
      authenticationInfo: { userVerified: ok, newCounter: 0 },
    })) as never
const WRITES = ['reply', 'notify', 'status']

function panel(options: { recordFails?: boolean | number; moderationOperator?: string } = {}) {
  const entry = setup({
    ...options,
    data: { tickets: ticketOperations({ verify: signature(true) }) },
    sessions: {
      [OPERATOR]: { id: 's1', userId: STAFF.toHexString(), passkeyAt: NOW },
      [VIEWER]: { id: 's2', userId: 'u-viewer', passkeyAt: NOW },
    },
    grants: {
      [STAFF.toHexString()]: { id: 'op-1', userId: STAFF.toHexString(), role: 'owner' },
      'u-viewer': { id: 'op-2', userId: 'u-viewer', role: 'viewer' },
    },
  })
  const post = (path: string, body: unknown, session: string | undefined = OPERATOR) =>
    entry.app.fetch(
      signedRequest(`/v1/tickets/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
        ...(session ? { session } : {}),
      }),
    )
  /** The passkey for a change, as the panel gets it. */
  const confirm = async (path: string, body: object, session?: string) => {
    const asked = (await (await post('ask', { action: path, ...body }, session)).json()) as {
      confirmation?: string
    }

    return { confirmation: asked.confirmation, response: { id: KEY_ID } }
  }
  /** What the panel does: a change goes with its own passkey. */
  const call = async (path: string, body: object, session?: string) =>
    post(
      path,
      WRITES.includes(path) ? { ...body, ...(await confirm(path, body, session)) } : body,
      session,
    )
  const ticket = async (path: string, body: object) =>
    ((await (await call(path, body)).json()) as { ticket: Ticket }).ticket

  return { ...entry, post, confirm, call, ticket }
}

/** An operation run straight, to move the clock, the session or the network under it. */
function direct(
  path: string,
  body: Record<string, unknown>,
  { at = NOW, session = 's1', ip = '203.0.113.7', user = STAFF.toHexString(), signed = true } = {},
) {
  const lines: { action: string; outcome: string }[] = []
  const run = ticketOperations({ verify: signature(signed) })[`POST /v1/tickets/${path}`]!.run({
    body,
    now: at,
    token: '',
    origin: 'https://panel.example.test',
    clientIp: ip,
    decision: {
      ok: true,
      capabilities: ['tickets.write'],
      operator: { id: 'op-1', userId: user, role: 'owner' },
      session: { id: session, userId: user, passkeyAt: at },
    },
    record: (line) => {
      lines.push(line)

      return Promise.resolve(true)
    },
  })

  return run.then((result) => ({ ...result, lines }))
}

/** The notice goes on its own after the answer: waits until it settles. */
async function settled(ticketId: string) {
  for (let i = 0; i < 200; i += 1) {
    const rows = await supportMessages()
      .find({ ticketId: new ObjectId(ticketId), from: 'team' })
      .toArray()

    if (rows.every((row) => row.email?.state === 'sent' || row.email?.state === 'failed'))
      return rows
    await Bun.sleep(10)
  }
  throw new Error('the notice never settled')
}

describe.skipIf(!mongoEnabled)('support chat, from the person to the operator and back', () => {
  const mine = { userId: { $in: [ANA.toHexString(), BIA.toHexString()] } }

  beforeAll(async () => {
    await connectDb()
    await users().insertMany([
      { _id: ANA, email: 'ana.silva@example.test', name: 'Ana Silva', language: 'pt-BR' },
      { _id: BIA, email: 'bia.costa@example.test', name: 'Bia Costa', language: 'de' },
      {
        _id: STAFF,
        email: 'staff@example.test',
        name: 'Staff',
        mfa: { passkeys: [{ id: KEY_ID, publicKey: 'AA', counter: 0 }] },
      },
    ] as never)
    await grantOperator({
      userId: STAFF.toHexString(),
      role: 'owner',
      grantedBy: 'server',
      expiresAt: later(24 * 60),
    })
  })
  beforeEach(() => {
    clock = NOW
    mails.length = 0
    provider = () => Response.json({ id: 'mail' })
    Object.assign(config.email, { resendApiKey: 're_simulated', from: 'no-reply@example.test' })
    Object.assign(config.mexericaSupportTickets, {
      enabled: true,
      chatEnabled: true,
      publicUrl: OFFICIAL_API_URL,
    })
    Object.assign(config.mexericaGestao, { enabled: true, listenHost: 'entry', entry: {} })
    globalThis.fetch = (async (
      url: string,
      init: { body: string; headers: Record<string, string> },
    ) => {
      if (url !== 'https://api.resend.com/emails') throw new Error('unexpected address')
      const body = JSON.parse(init.body) as Omit<Mail, 'key'>

      mails.push({ ...body, key: new Headers(init.headers).get('idempotency-key') })

      return provider()
    }) as unknown as typeof fetch
  })
  afterEach(async () => {
    globalThis.fetch = realFetch
    Object.assign(config.email, realEmail)
    Object.assign(config.mexericaSupportTickets, realTickets)
    Object.assign(config.mexericaGestao, realGestao)
    await supportTickets().deleteMany(mine)
    await supportMessages().deleteMany(mine)
    await supportQuotas().deleteMany({ _id: { $in: [ANA.toHexString(), BIA.toHexString()] } })
  })
  afterAll(async () => {
    await users().deleteMany({ _id: { $in: [ANA, BIA, STAFF] } })
    await gestaoOperators().deleteMany({ userId: STAFF.toHexString() })
    await confirmations().deleteMany({ operatorUserId: STAFF.toHexString() })
    await closeDb()
  })

  test('a request reaches the queue before any e-mail; the answer reaches the person, then the e-mail', async () => {
    const opened = await open(ANA, `O chat travou\nMinha senha é password=${TYPED}`)

    expect(opened).toMatchObject({ title: 'O chat travou', status: 'new', unread: false })
    const { call, ticket, entries } = panel()
    const queue = (await (await call('list', {})).json()) as { tickets: Ticket[] }
    const queued = queue.tickets.find((row) => row.id === opened.id)

    expect(queued).toMatchObject({
      waiting: true,
      account: { id: ANA.toHexString(), email: 'a•••@e•••.test', name: 'A. S.' },
    })
    expect(mails).toEqual([])
    expect(JSON.stringify(await ticket('read', { id: opened.id }))).not.toContain('ana.silva')

    // The provider holds its answer: the reply is already with the person.
    let release = () => {}

    provider = () =>
      new Promise((resolve) => {
        release = () => resolve(Response.json({ id: 'mail' }))
      })
    const answered = await ticket('reply', {
      id: opened.id,
      clientId: randomUUID(),
      text: 'Reinicie o app, por favor.',
    })

    expect(answered).toMatchObject({ status: 'in_review', waiting: false })
    expect(answered.messages[1]).toMatchObject({ from: 'team', operatorId: 'op-1' })
    const seen = await read(person(ANA).get(`/tickets/${opened.id}`))

    expect(seen).toMatchObject({ status: 'in_review', unread: true })
    expect(seen.messages[1]).toMatchObject({ from: 'team', text: 'Reinicie o app, por favor.' })
    expect(seen.messages[1]).not.toHaveProperty('operatorId')
    expect(seen.messages[1]).not.toHaveProperty('email')
    while (mails.length === 0) await Bun.sleep(5)
    release()
    await settled(opened.id)
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({
      to: ['ana.silva@example.test'],
      subject: 'A equipe do Mexerica respondeu você',
    })
    expect(mails[0]!.text + mails[0]!.html).not.toContain('Reinicie')
    expect(entries.filter((entry) => entry.action === 'tickets.reply')).toMatchObject([
      {
        outcome: 'allowed',
        operatorId: 'op-1',
        target: { kind: 'ticket', id: opened.id },
      },
    ])

    expect((await person(ANA).post(`/tickets/${opened.id}/seen`)).status).toBe(200)
    expect((await read(person(ANA).get(`/tickets/${opened.id}`))).unread).toBe(false)
  })

  test('each person reads and writes only their own', async () => {
    const ana = await open(ANA, 'Pedido da Ana')
    const bia = await open(BIA, 'Frage von Bia')

    await panel().ticket('reply', { id: ana.id, clientId: randomUUID(), text: 'Só para a Ana' })
    await settled(ana.id)
    const list = (await (await person(BIA).get('/tickets')).json()) as { tickets: Ticket[] }

    expect(list.tickets.map((row) => row.id)).toEqual([bia.id])
    expect((await person(BIA).get(`/tickets/${ana.id}`)).status).toBe(404)
    expect(
      (await person(BIA).post(`/tickets/${ana.id}/messages`, { clientId: randomUUID(), text: 'x' }))
        .status,
    ).toBe(404)
    expect((await person(BIA).post(`/tickets/${ana.id}/seen`)).status).toBe(404)
    expect(mails.map((mail) => mail.to)).toEqual([['ana.silva@example.test']])
  })

  test('without a grant, or with one that does not cover tickets, nothing opens', async () => {
    const { id } = await open(ANA, 'Pedido')
    const { call, entries } = panel()
    const reply = { id, clientId: randomUUID(), text: 'x' }

    for (const [path, body] of [
      ['list', {}],
      ['read', { id }],
      ['reply', reply],
      ['notify', { id, message: id }],
      ['status', { id, from: 'new', to: 'resolved' }],
    ] as const) {
      expect((await call(path, body, '')).status).toBe(401)
      expect((await call(path, body, VIEWER)).status).toBe(403)
    }
    expect(entries.every((entry) => entry.outcome === 'refused')).toBe(true)
    // What cannot be recorded does not happen.
    expect(
      (await panel({ recordFails: true }).post('ask', { action: 'reply', ...reply })).status,
    ).toBe(503)
    // The passkey was asked for on record; the change itself could not be written down.
    expect((await panel({ recordFails: 1 }).call('reply', reply)).status).toBe(503)
    expect(await supportMessages().countDocuments({ ticketId: new ObjectId(id) })).toBe(0)
    expect(mails).toEqual([])
  })

  test('a failed e-mail stays visible, keeps the answer, and is sent again once', async () => {
    const { id } = await open(ANA, 'Pedido')
    const { ticket, call } = panel()

    provider = () => new Response('down', { status: 500 })
    await ticket('reply', { id, clientId: randomUUID(), text: 'Resposta' })
    await settled(id)
    const failed = (await ticket('read', { id })).messages[1]!

    expect(failed).toMatchObject({
      text: 'Resposta',
      email: { state: 'failed', reason: 'unavailable' },
    })
    expect((await read(person(ANA).get(`/tickets/${id}`))).messages[1]!.text).toBe('Resposta')

    provider = () => Response.json({ id: 'mail' })
    await Promise.all([
      call('notify', { id, message: failed.id }),
      call('notify', { id, message: failed.id }),
    ])
    const again = await ticket('notify', { id, message: failed.id })

    expect(again.messages).toHaveLength(2)
    expect(again.messages[1]!.email?.state).toBe('sent')
    expect(mails).toHaveLength(2)
    // Both tries carry one key and one text, so the provider itself delivers it once.
    expect(mails[1]).toEqual(mails[0]!)
    expect(mails[0]!.key).toStartWith(`support-reply/${failed.id}/`)

    const other = await open(BIA, 'Frage')

    // A message is notified only through its own ticket.
    await call('notify', { id: other.id, message: failed.id })
    expect(mails).toHaveLength(2)
  })

  test('switched off, neither side reads or writes, no e-mail leaves, and all is back once on', async () => {
    const { id } = await open(ANA, 'Pedido')
    const { call, ticket } = panel()

    provider = () => new Response('down', { status: 500 })
    await ticket('reply', { id, clientId: randomUUID(), text: 'Resposta' })
    await settled(id)
    const failed = (await ticket('read', { id })).messages[1]!
    const waiting = (await addMessage(
      (await findTicket(id))!,
      { from: 'team', clientId: randomUUID(), text: 'Outra' },
      NOW,
    ))!.row
    const kept = async () => [await findTicket(id), await supportMessages().find(mine).toArray()]
    const before = await kept()
    const announced = async () =>
      (await (
        await createSupportTicketRoutes().request('/mexerica-support/capabilities')
      ).json()) as { supportChat?: number }

    provider = () => Response.json({ id: 'mail' })
    mails.length = 0
    expect((await announced()).supportChat).toBe(1)
    config.mexericaSupportTickets.chatEnabled = false
    expect(await announced()).not.toHaveProperty('supportChat')
    for (const [path, body] of [
      ['list', {}],
      ['read', { id }],
      ['reply', { id, clientId: randomUUID(), text: 'x' }],
      ['notify', { id, message: failed.id }],
      ['status', { id, from: 'in_review', to: 'resolved' }],
    ] as const) {
      const refused = await call(path, body)

      expect(refused.status).toBe(409)
      expect(await refused.json()).toEqual({ error: { code: 'support_disabled' } })
    }
    const ana = person(ANA)
    const written = { clientId: randomUUID(), text: 'x' }

    for (const response of [
      await ana.get('/tickets'),
      await ana.get(`/tickets/${id}`),
      await ana.post('/tickets', written),
      await ana.post(`/tickets/${id}/messages`, written),
      await ana.post(`/tickets/${id}/seen`),
    ])
      expect(response.status).toBe(404)
    // An answer kept just before the switch: its e-mail does not go out either.
    expect(await sendNotice(waiting._id, NOW)).toBe(false)
    expect(mails).toEqual([])
    expect(await kept()).toEqual(before)

    config.mexericaSupportTickets.chatEnabled = true
    expect((await ticket('notify', { id, message: failed.id })).messages[1]!.email?.state).toBe(
      'sent',
    )
    expect(await sendNotice(waiting._id, NOW)).toBe(true)
    expect(mails).toHaveLength(2)
  })

  test('the designated operator gets the ticket area only when opted in, not the viewer', async () => {
    const { app, post } = panel({ moderationOperator: STAFF.toHexString() })
    const me = (session: string) => app.fetch(signedRequest('/v1/me', { session }))

    expect(await (await me(OPERATOR)).json()).toMatchObject({
      capabilities: expect.arrayContaining(['tickets.read', 'tickets.write']),
    })
    expect((await post('list', {})).status).toBe(200)
    expect((await me(VIEWER)).status).toBe(403)
    expect((await post('list', {}, VIEWER)).status).toBe(403)

    config.mexericaSupportTickets.chatEnabled = false
    expect(await (await me(OPERATOR)).json()).toMatchObject({
      capabilities: [
        'self.read',
        'moderation.read',
        'moderation.decide',
        'stock.read',
        'stock.write',
      ],
    })
    expect((await post('list', {})).status).toBe(404)
  })

  test('only idle conversations expire; existing Bot reports survive, and turning chat off stops cleanup', async () => {
    config.mexericaSupportTickets.retentionMonths = 2
    const cutoff = retentionCutoff(NOW, 2)
    const inactive = new Date(cutoff.getTime() - 1)
    const active = new Date(cutoff.getTime() + 1)

    clock = inactive
    const expired = await open(ANA, 'Expired conversation')
    const kept = await open(BIA, 'Still active')
    const legacy = await open(ANA, 'Original Bot report')
    const untouched = await open(BIA, 'Untouched Bot report')

    for (const ticket of [legacy, untouched]) {
      await supportTickets().updateOne(
        { _id: new ObjectId(ticket.id) },
        { $set: { origin: 'bot' } },
      )
    }
    await supportTickets().updateOne(
      { _id: new ObjectId(untouched.id) },
      { $unset: { lastMessageAt: '' } },
    )
    for (const [ticket, at] of [
      [expired, cutoff],
      [kept, active],
      [legacy, inactive],
    ] as const) {
      await addMessage(
        (await findTicket(ticket.id))!,
        { from: 'person', clientId: randomUUID(), text: 'Follow-up' },
        at,
      )
    }
    const correlationId = randomUUID()

    await gestaoAudit().insertOne({
      at: NOW,
      correlationId,
      operatorId: 'operator',
      role: 'owner',
      action: 'tickets.read',
      target: { kind: 'ticket', id: expired.id },
      outcome: 'allowed',
    })
    try {
      config.mexericaSupportTickets.chatEnabled = false
      expect(await expireSupportConversations(NOW)).toBe(0)
      expect(await findTicket(expired.id)).not.toBeNull()
      config.mexericaSupportTickets.chatEnabled = true
      expect(await expireSupportConversations(NOW)).toBe(2)
      expect(await expireSupportConversations(NOW)).toBe(0)
      expect(await findTicket(expired.id)).toBeNull()
      expect(await findTicket(kept.id)).toMatchObject({ lastMessageAt: active })
      expect(await findTicket(legacy.id)).toMatchObject({
        origin: 'bot',
        description: 'Original Bot report',
      })
      expect(await findTicket(untouched.id)).toMatchObject({ origin: 'bot' })
      expect(
        await supportMessages().countDocuments({
          userId: { $in: [ANA.toHexString(), BIA.toHexString()] },
        }),
      ).toBe(1)
      const access = await gestaoAudit().findOne({ correlationId })

      expect(access?.target).toBeUndefined()
      expect(access?.targetErased).toBe(true)
    } finally {
      await gestaoAudit().deleteOne({ correlationId })
    }
  })

  test('each reason a notice fails is told apart, and a try cut short can be repeated', async () => {
    const { id } = await open(ANA, 'Pedido')
    const row = (await findTicket(id))!
    const added = await addMessage(row, { from: 'team', clientId: randomUUID(), text: 'x' }, NOW)
    const message = added!.row._id
    const state = async () => (await supportMessages().findOne({ _id: message }))!.email!

    await sendNotice(message, NOW, { configured: () => false })
    expect(await state()).toMatchObject({ state: 'failed', reason: 'not_configured' })
    await sendNotice(message, NOW, { address: () => Promise.resolve(null) })
    expect(await state()).toMatchObject({ state: 'failed', reason: 'no_address' })
    provider = () => new Response('Invalid `to` field', { status: 422 })
    await sendNotice(message, NOW)
    expect(await state()).toMatchObject({ state: 'failed', reason: 'refused', attempts: 3 })

    await supportMessages().updateOne(
      { _id: message },
      { $set: { 'email.state': 'sending', 'email.at': NOW } },
    )
    provider = () => Response.json({ id: 'mail' })
    expect(await sendNotice(message, NOW)).toBe(false)
    expect(await sendNotice(message, new Date(NOW.getTime() + SENDING_TIMEOUT_MS + 1))).toBe(true)
    expect((await state()).state).toBe('sent')
    expect(await sendNotice(message, later(60))).toBe(false)
  })

  test('no change without a passkey of its own: this action, this ticket, this content, once', async () => {
    const { id } = await open(ANA, 'Pedido')
    const other = await open(BIA, 'Frage')
    const { post, confirm, ticket, entries } = panel()
    const reply = { id, clientId: randomUUID(), text: 'Resposta' }
    const move = { id, from: 'new', to: 'resolved' }
    const before = [await findTicket(id), await findTicket(other.id)]
    const refusedAs = async (path: string, body: object) => {
      const response = await post(path, body)

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: { code: 'not_confirmed' } })
    }

    // None, as an older panel sends it, and one that was never given.
    await refusedAs('reply', reply)
    await refusedAs('status', move)
    await refusedAs('notify', { id, message: id })
    await refusedAs('reply', { ...reply, confirmation: 'A'.repeat(43), response: { id: KEY_ID } })
    // Any part of what was confirmed, changed afterwards.
    for (const change of [{ text: 'Outra resposta' }, { clientId: randomUUID() }, { id: other.id }])
      await refusedAs('reply', { ...reply, ...(await confirm('reply', reply)), ...change })
    await refusedAs('status', { ...move, ...(await confirm('status', move)), to: 'in_review' })
    // One change's passkey is not another's, here or on an account.
    await refusedAs('status', { ...move, ...(await confirm('reply', reply)) })
    const asker = { userId: STAFF.toHexString(), sessionId: 's1', clientIp: '203.0.113.7' }
    const { confirmation, response } = await confirm('status', move)

    expect(
      await takeConfirmation(
        asker,
        confirmation,
        response,
        'https://panel.example.test',
        NOW,
        signature(true),
      ),
    ).toBeNull()
    // Spent by the refusal: the right content cannot follow it.
    const spent = await confirm('reply', reply)

    await refusedAs('reply', { ...reply, ...spent, text: 'Outra' })
    await refusedAs('reply', { ...reply, ...spent })
    expect([await findTicket(id), await findTicket(other.id)]).toEqual(before)
    expect(await supportMessages().countDocuments(mine)).toBe(0)
    expect(mails).toEqual([])
    expect(entries.some((entry) => entry.action === 'tickets.reply')).toBe(false)

    // The text is never kept with the confirmation.
    const kept = await confirmations().find({ operatorUserId: STAFF.toHexString() }).toArray()

    expect(kept.length).toBeGreaterThan(0)
    expect(JSON.stringify(kept)).not.toContain('Resposta')

    const good = await confirm('reply', reply)
    const both = await Promise.all([
      post('reply', { ...reply, ...good }),
      post('reply', { ...reply, ...good }),
    ])

    expect(both.map((response) => response.status).toSorted((x, y) => x - y)).toEqual([200, 409])
    await settled(id)
    expect((await ticket('read', { id })).messages).toHaveLength(2)
    expect(mails).toHaveLength(1)
  })

  test('a passkey holds for two minutes, one session, one network and one operator, and must be signed', async () => {
    const { id } = await open(ANA, 'Pedido')
    const move = { id, from: 'new', to: 'in_review' }
    const asked = async () => {
      const { body } = await direct('ask', { action: 'status', ...move })

      return {
        ...move,
        confirmation: (body as { confirmation: string }).confirmation,
        response: { id: KEY_ID },
      }
    }

    for (const under of [
      { at: new Date(NOW.getTime() + CONFIRMATION_TTL_MS) },
      { session: 's2' },
      { ip: '198.51.100.9' },
      { user: ANA.toHexString() },
      { signed: false },
    ]) {
      const refused = await direct('status', await asked(), under)

      expect(refused).toMatchObject({ status: 409, body: { error: { code: 'not_confirmed' } } })
      expect(refused.lines).toEqual([])
    }
    expect((await findTicket(id))!.status).toBe('new')
    const done = await direct('status', await asked(), {
      at: new Date(NOW.getTime() + CONFIRMATION_TTL_MS - 1),
    })

    expect(done.body).toMatchObject({ changed: true, ticket: { status: 'in_review' } })
    expect(done.lines).toEqual([
      { action: 'tickets.status', target: { kind: 'ticket', id }, outcome: 'allowed' },
    ] as never)

    // Without a passkey on the account there is nothing to confirm with.
    await users().updateOne({ _id: STAFF }, { $set: { 'mfa.passkeys': [] } })
    const none = await direct('ask', { action: 'status', ...move })

    await users().updateOne(
      { _id: STAFF },
      { $set: { 'mfa.passkeys': [{ id: KEY_ID, publicKey: 'AA', counter: 0 }] } },
    )
    expect(none).toMatchObject({ status: 409, body: { error: { code: 'passkey_required' } } })
  })

  test('sending the same thing again, at once or later, keeps one of it', async () => {
    const clientId = randomUUID()
    const twice = await Promise.all([open(ANA, 'Pedido', clientId), open(ANA, 'Pedido', clientId)])
    const id = twice[0].id

    expect(twice[1].id).toBe(id)
    const { ticket } = panel()
    const reply = { id, clientId: randomUUID(), text: 'Resposta' }

    await Promise.all([ticket('reply', reply), ticket('reply', reply)])
    await settled(id)
    expect((await ticket('reply', reply)).messages).toHaveLength(2)
    expect(mails).toHaveLength(1)

    const written = { clientId: randomUUID(), text: 'Obrigada' }

    clock = later(1)
    await person(ANA).post(`/tickets/${id}/messages`, written)
    await ticket('status', { id, from: 'in_review', to: 'resolved' })
    clock = later(2)
    const after = await read(person(ANA).post(`/tickets/${id}/messages`, written))

    // The late repeat neither adds a message nor opens the ticket again.
    expect(after.messages).toHaveLength(3)
    expect(after.status).toBe('resolved')
  })

  test('states move only from what the operator saw; writing on a resolved one opens it again', async () => {
    const { id } = await open(ANA, 'Pedido')
    const { call, ticket } = panel()
    const move = async (from: string, to: string) =>
      ((await (await call('status', { id, from, to })).json()) as { changed: boolean }).changed

    expect(await move('in_review', 'resolved')).toBe(false)
    expect(await move('new', 'resolved')).toBe(true)
    expect((await call('status', { id, from: 'resolved', to: 'gone' })).status).toBe(400)
    clock = later(1)
    const reopened = await read(
      person(ANA).post(`/tickets/${id}/messages`, { clientId: randomUUID(), text: 'Voltou' }),
    )

    expect(reopened.status).toBe('new')
    expect(await ticket('read', { id })).toMatchObject({ waiting: true })
  })

  test('a Bot, a command-line token and a conversation token are refused', async () => {
    const { id } = await open(ANA, 'Pedido')

    for (const extra of [
      { cliToken: { id: 't', kind: 'agent' } },
      { agentRun: true },
      { previewConversationOwnerUserId: ANA.toHexString() },
    ]) {
      const caller = person(ANA, extra)

      expect((await caller.get('/tickets')).status).toBe(403)
      expect((await caller.get(`/tickets/${id}`)).status).toBe(403)
      expect((await caller.post('/tickets', { clientId: randomUUID(), text: 'x' })).status).toBe(
        403,
      )
    }
  })

  test('a report sent from a card joins the queue; a chat ticket never shows in the app’s admin', async () => {
    const draft = await mongoSupportReportStore.create(
      {
        userId: ANA.toHexString(),
        teamId: TEAM,
        sessionId: 's',
        origin: 'bot',
        kind: 'bug',
        title: 'The chat froze',
        description: 'After sending a message the chat stopped.',
      },
      NOW,
      60_000,
    )
    const id = draft._id.toHexString()
    const { ticket } = panel()

    expect(await ticket('read', { id })).toBeNull()
    await mongoSupportReportStore.decide(id, ANA.toHexString(), 'new', {}, NOW)
    expect(await ticket('read', { id })).toMatchObject({ title: 'The chat froze', waiting: true })
    await ticket('reply', { id, clientId: randomUUID(), text: 'Corrigido' })
    await settled(id)
    expect((await read(person(ANA).get(`/tickets/${id}`))).messages).toHaveLength(2)

    const chat = await open(ANA, 'Privado')
    const listed = await mongoSupportReportStore.list({}, 50)

    expect(listed.tickets.map((row) => row._id.toHexString())).not.toContain(chat.id)
    expect(await mongoSupportReportStore.setStatus(chat.id, 'resolved', 'admin', NOW)).toBeNull()

    const messages = SUPPORT_TICKET_DATA.find(
      (entry) => entry.collection === 'mexerica_support_ticket_messages',
    )!

    await messages.eraseTeam!(TEAM)
    expect(await supportMessages().countDocuments({ teamId: TEAM })).toBe(0)
  })

  test('erasing the account erases its conversations; an answer to one being erased leaves nothing', async () => {
    const { id } = await open(ANA, 'Pedido')
    const bia = await open(BIA, 'Frage')

    for (const who of [ANA, BIA])
      await person(who).post(`/tickets/${who === ANA ? id : bia.id}/messages`, {
        clientId: randomUUID(),
        text: 'mais',
      })
    const stale = (await findTicket(id))!
    const correlationId = randomUUID()

    for (const ticketId of [id, bia.id])
      await recordGestaoEntry({
        at: NOW,
        correlationId,
        operatorId: 'op-1',
        role: 'owner',
        action: 'tickets.reply',
        target: { kind: 'ticket', id: ticketId },
        outcome: 'allowed',
      })

    for (const entry of SUPPORT_TICKET_DATA) await entry.eraseAccount?.(ANA.toHexString())
    expect(
      await addMessage(stale, { from: 'team', clientId: randomUUID(), text: 'tarde' }, NOW),
    ).toBeNull()
    expect(await supportMessages().countDocuments({ userId: ANA.toHexString() })).toBe(0)
    expect(await supportTickets().countDocuments({ userId: ANA.toHexString() })).toBe(0)
    expect((await read(person(BIA).get(`/tickets/${bia.id}`))).messages).toHaveLength(2)
    // The access record keeps that it happened, not on which erased ticket.
    const lines = await gestaoAudit().find({ correlationId }).sort({ _id: 1 }).toArray()

    await gestaoAudit().deleteMany({ correlationId })
    expect(lines[0]).toMatchObject({ action: 'tickets.reply', targetErased: true })
    expect(lines[0]).not.toHaveProperty('target')
    expect(lines[1]!.target).toEqual({ kind: 'ticket', id: bia.id })
  })

  test('requests sent together pass no limit together, and a huge one is refused unread', async () => {
    const together = await Promise.all(
      Array.from({ length: 40 }, () =>
        person(ANA).post('/tickets', { clientId: randomUUID(), text: 'x' }),
      ),
    )

    expect(together.filter((response) => response.status === 200)).toHaveLength(TICKETS_PER_DAY)
    expect(await supportTickets().countDocuments({ userId: ANA.toHexString() })).toBe(
      TICKETS_PER_DAY,
    )
    const huge = await person(BIA).post('/tickets', {
      clientId: randomUUID(),
      text: 'x'.repeat(40_000),
    })

    expect(huge.status).toBe(413)
  })

  test('limits: tickets a day, messages in ten minutes, and what a request may carry', async () => {
    for (let i = 0; i < TICKETS_PER_DAY; i += 1) await open(ANA, `Pedido ${String(i)}`)
    expect((await person(ANA).post('/tickets', { clientId: randomUUID(), text: 'x' })).status).toBe(
      429,
    )
    const { id } = await open(BIA, 'Frage')
    const send = (body: unknown) => person(BIA).post(`/tickets/${id}/messages`, body)

    for (let i = 0; i < 20; i += 1)
      expect((await send({ clientId: randomUUID(), text: 'x' })).status).toBe(200)
    expect((await send({ clientId: randomUUID(), text: 'x' })).status).toBe(429)
    for (const body of [
      {},
      { clientId: 'x', text: 'x' },
      { clientId: randomUUID(), text: '  ' },
      { clientId: randomUUID(), text: 'x'.repeat(4_001) },
      { clientId: randomUUID(), text: 'x', userId: ANA.toHexString() },
    ])
      expect((await send(body)).status).toBe(400)
  })
})
