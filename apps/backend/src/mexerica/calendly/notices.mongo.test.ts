import { createHmac } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { CALENDLY_API } from './api'
import { fakeCalendly } from './calendly.fixture'
import { eraseWhere } from './connections'
import { createCalendlyHookRoutes, createCalendlyNoticeRoutes } from './hook-routes'
import { RECHECK_MS, syncDueHooks } from './hooks'
import { noticeAlert } from './notice-views'
import { signedBy } from './notices'
import { createCalendlyRoutes } from './routes'
import { calendlyConnections, calendlyDeliveries, calendlyNotices } from './store'

import type { CalendlyConnection, CalendlyNotice } from './store'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const BASE = 'https://servidor.example.com'
const saved = config.mexericaGoogleCalendar
const savedSwitch = process.env.MEXERICA_CALENDLY

let calendly: ReturnType<typeof fakeCalendly>
let sent: CalendlyNotice[]

const sign = (key: string, body: string, at = Math.floor(Date.now() / 1000)) =>
  `t=${String(at)},v1=${createHmac('sha256', key)
    .update(`${String(at)}.${body}`)
    .digest('hex')}`

function app(baseUrl: string | null = BASE, kind = 'app') {
  const root = new Hono()

  root.onError(errorHandler)
  root.use('/teams/*', async (c, next) => {
    c.set('userId' as never, userId)
    c.set('teamId' as never, teamId)
    c.set('sessionId' as never, 'app-session')
    await next()
  })
  root.route('/teams', createCalendlyRoutes({ fetch: calendly.fetch, baseUrl }).team)
  root.route(
    '/mexerica-calendly-hooks',
    createCalendlyHookRoutes(async (_row, notice) => {
      sent.push(notice)
    }),
  )
  root.route(
    '/mexerica-calendly',
    createCalendlyNoticeRoutes(async (c, next) => {
      c.set('userId' as never, userId)
      if (kind === 'cli') c.set('cliToken' as never, true as never)
      else c.set('sessionId' as never, 'app-session')
      await next()
    }),
  )

  return root
}

const send = (root: Hono, method: string, path: string, body?: unknown) =>
  root.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

type View = { id: string; notices: { state: string; switches: Record<string, boolean> } }

async function connect(root: Hono, slug = 'ana', scopes?: string[]) {
  const account = calendly.addAccount(slug, scopes ? { scopes } : {})
  const res = await send(root, 'POST', '/teams/accounts', { key: account.key })

  return { account, view: (await res.json()) as View }
}

function delivery(user: string, event: string, payload: Record<string, unknown>) {
  return JSON.stringify({
    event,
    created_at: '2026-12-19T12:00:00.000000Z',
    created_by: user,
    payload: {
      name: 'Ana Maria Exemplo',
      first_name: null,
      email: 'convidada@example.com',
      rescheduled: false,
      old_invitee: null,
      new_invitee: null,
      scheduled_event: { name: 'Conversa de 30 min', start_time: '2026-12-22T13:00:00.000000Z' },
      ...payload,
    },
  })
}

async function post(root: Hono, body: string, signature?: string, path?: string) {
  const sub = calendly.subscriptions[0]!
  const target = path ?? new URL(sub.url).pathname

  return root.request(target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'calendly-webhook-signature': signature ?? sign(sub.signingKey, body),
    },
    body,
  })
}

const invitee = (id: string) => `${CALENDLY_API}/scheduled_events/E1/invitees/${id}`

describe.skipIf(!process.env.TEST_MONGODB_URI)('Calendly booking notices on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaGoogleCalendar = saved
    if (savedSwitch === undefined) delete process.env.MEXERICA_CALENDLY
    else process.env.MEXERICA_CALENDLY = savedSwitch
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaGoogleCalendar = {
      ...saved,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    delete process.env.MEXERICA_CALENDLY
    calendly = fakeCalendly()
    sent = []
    await calendlyConnections().deleteMany({})
    await calendlyNotices().deleteMany({})
    await calendlyDeliveries().deleteMany({})
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe Teste',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  test('connecting subscribes the account’s own user at an opaque path with its own key', async () => {
    const root = app()
    const { account, view } = await connect(root)
    const sub = calendly.subscriptions[0]!

    expect(view.notices).toEqual({
      state: 'on',
      switches: { booked: true, canceled: true, rescheduled: true },
    })
    expect(calendly.subscriptions).toHaveLength(1)
    expect(sub.user).toBe(account.uri)
    expect(sub.events).toEqual(['invitee.created', 'invitee.canceled'])
    expect(sub.url).toMatch(
      /^https:\/\/servidor\.example\.com\/mexerica-calendly-hooks\/[\w-]{43}$/u,
    )
    const row = await calendlyConnections().findOne({})
    const stored = JSON.stringify(row)

    expect(stored).not.toContain(sub.signingKey)
    expect(stored).not.toContain(sub.url.split('/').pop()!)
    expect(sub.signingKey).toMatch(/^[a-f0-9]{64}$/u)
  })

  test('every notice off ends the subscription; one back on makes a new one', async () => {
    const root = app()
    const { view } = await connect(root)
    const off = { booked: false, canceled: false, rescheduled: false }
    const res = await send(root, 'PUT', `/teams/accounts/${view.id}/notices`, off)

    expect(((await res.json()) as View).notices).toEqual({ state: 'off', switches: off })
    expect(calendly.subscriptions).toHaveLength(0)
    const on = await send(root, 'PUT', `/teams/accounts/${view.id}/notices`, {
      ...off,
      booked: true,
    })

    expect(((await on.json()) as View).notices.state).toBe('on')
    expect(calendly.subscriptions).toHaveLength(1)
    expect(
      (await send(root, 'PUT', `/teams/accounts/${view.id}/notices`, { booked: 'yes' })).status,
    ).toBe(400)
  })

  test('without a public https address there is nothing to subscribe', async () => {
    for (const base of [null, 'http://servidor.example.com']) {
      const root = app(base)
      const { view } = await connect(root, base ? 'bia' : 'ana')

      expect(view.notices.state).toBe('unavailable')
    }
    expect(calendly.subscriptions).toHaveLength(0)
  })

  test('a key that cannot subscribe says so and names what it lacks', async () => {
    const root = app()
    const { view } = await connect(root, 'ana', [
      'users:read',
      'event_types:read',
      'scheduled_events:read',
    ])

    expect(view.notices.state).toBe('failed')
    expect((await calendlyConnections().findOne({}))?.missingScopes).toContain('webhooks:write')
  })

  test('a signed booking becomes one notice with the first name only; repeats and forgeries do not', async () => {
    const root = app()
    const { account } = await connect(root)
    const body = delivery(account.uri, 'invitee.created', { uri: invitee('I1') })

    expect((await post(root, body)).status).toBe(200)
    expect((await post(root, body)).status).toBe(200)
    expect(sent).toHaveLength(1)
    const notice = sent[0]!

    expect(notice).toMatchObject({ kind: 'booked', guest: 'Ana', eventName: 'Conversa de 30 min' })
    expect(JSON.stringify(await calendlyNotices().findOne({}))).not.toContain('example.com')
    const sub = calendly.subscriptions[0]!
    const other = delivery(account.uri, 'invitee.created', { uri: invitee('I2') })

    expect((await post(root, other, sign('outra-chave', other))).status).toBe(401)
    expect((await post(root, other, sign(sub.signingKey, other, 1_700_000_000))).status).toBe(401)
    expect((await post(root, other, '')).status).toBe(401)
    expect(
      (await post(root, other, undefined, '/mexerica-calendly-hooks/' + 'x'.repeat(43))).status,
    ).toBe(410)
    expect((await post(root, other, undefined, '/mexerica-calendly-hooks/curto')).status).toBe(410)
    const someone = delivery(`${CALENDLY_API}/users/U-outra`, 'invitee.created', {
      uri: invitee('I3'),
    })

    expect((await post(root, someone)).status).toBe(200)
    expect(sent).toHaveLength(1)
    const big = 'x'.repeat(70 * 1024)

    expect((await post(root, big, sign(sub.signingKey, big))).status).toBe(413)
  })

  test('a reschedule is one notice with both times, in either order; a host’s own cancel is quiet', async () => {
    const root = app()
    const { account } = await connect(root)
    const canceled = (from: string, to: string) =>
      delivery(account.uri, 'invitee.canceled', {
        uri: invitee(from),
        rescheduled: true,
        new_invitee: invitee(to),
        scheduled_event: { name: 'Conversa de 30 min', start_time: '2026-12-22T13:00:00Z' },
      })
    const created = (to: string, from: string) =>
      delivery(account.uri, 'invitee.created', {
        uri: invitee(to),
        old_invitee: invitee(from),
        scheduled_event: { name: 'Conversa de 30 min', start_time: '2026-12-23T15:00:00Z' },
      })

    await post(root, canceled('A1', 'A2'))
    await post(root, created('A2', 'A1'))
    await post(root, created('B2', 'B1'))
    await post(root, canceled('B1', 'B2'))
    const notices = await calendlyNotices().find({}).sort({ createdAt: 1 }).toArray()

    expect(notices.map((n) => [n.kind, n.previousStart, n.start])).toEqual([
      ['rescheduled', '2026-12-22T13:00:00.000Z', '2026-12-23T15:00:00.000Z'],
      ['rescheduled', '2026-12-22T13:00:00.000Z', '2026-12-23T15:00:00.000Z'],
    ])
    await post(
      root,
      delivery(account.uri, 'invitee.canceled', {
        uri: invitee('C1'),
        cancellation: { canceler_type: 'host' },
      }),
    )
    await post(
      root,
      delivery(account.uri, 'invitee.canceled', {
        uri: invitee('D1'),
        cancellation: { canceler_type: 'invitee' },
      }),
    )
    expect(sent.map((n) => n.kind)).toEqual(['rescheduled', 'rescheduled', 'canceled'])
  })

  test('a notice turned off is not kept; the others still are', async () => {
    const root = app()
    const { account, view } = await connect(root)

    await send(root, 'PUT', `/teams/accounts/${view.id}/notices`, {
      booked: false,
      canceled: true,
      rescheduled: true,
    })
    await post(root, delivery(account.uri, 'invitee.created', { uri: invitee('I1') }))
    await post(root, delivery(account.uri, 'invitee.canceled', { uri: invitee('I1') }))
    expect(sent.map((n) => n.kind)).toEqual(['canceled'])
  })

  test('the computer reads unseen notices once; a token without the app is refused', async () => {
    const root = app()
    const { account } = await connect(root)

    await post(root, delivery(account.uri, 'invitee.created', { uri: invitee('I1') }))
    const listed = (await (await send(root, 'GET', '/mexerica-calendly/notices')).json()) as {
      notices: { id: string; kind: string; guest: string }[]
    }

    expect(listed.notices).toHaveLength(1)
    expect(listed.notices[0]).toMatchObject({ kind: 'booked', guest: 'Ana' })
    expect(
      (
        await send(root, 'POST', '/mexerica-calendly/notices/seen', {
          ids: [listed.notices[0]!.id],
        })
      ).status,
    ).toBe(204)
    expect(await (await send(root, 'GET', '/mexerica-calendly/notices')).json()).toEqual({
      notices: [],
    })
    expect((await send(app(BASE, 'cli'), 'GET', '/mexerica-calendly/notices')).status).toBe(403)
  })

  test('disconnecting ends the subscription and removes the notices; erasure removes them too', async () => {
    const root = app()
    const { account, view } = await connect(root)

    await post(root, delivery(account.uri, 'invitee.created', { uri: invitee('I1') }))
    expect((await send(root, 'DELETE', `/teams/accounts/${view.id}`)).status).toBe(200)
    expect(calendly.subscriptions).toHaveLength(0)
    expect(await calendlyNotices().countDocuments({})).toBe(0)
    expect(await calendlyDeliveries().countDocuments({})).toBe(0)
    const again = await connect(root, 'bia')

    await post(root, delivery(again.account.uri, 'invitee.created', { uri: invitee('I2') }))
    await eraseWhere({ userId })
    expect(await calendlyNotices().countDocuments({})).toBe(0)
    expect(await calendlyDeliveries().countDocuments({})).toBe(0)
  })

  test('a subscription Calendly disabled is made again by the sweep; one it cannot read is kept', async () => {
    const root = app()
    const { account } = await connect(root, 'ana', [
      'users:read',
      'event_types:read',
      'scheduled_events:read',
      'webhooks:write',
      'webhooks:read',
    ])
    const later = new Date(Date.now() + RECHECK_MS + 60_000)
    const first = calendly.subscriptions[0]!.uri

    calendly.subscriptions[0]!.state = 'disabled'
    expect(await syncDueHooks({ fetch: calendly.fetch, baseUrl: BASE }, later)).toBe(1)
    expect(calendly.subscriptions).toHaveLength(1)
    expect(calendly.subscriptions[0]!.uri).not.toBe(first)
    const row = (await calendlyConnections().findOne({})) as CalendlyConnection

    expect(row.hook?.subscriptionUri).toBe(calendly.subscriptions[0]!.uri)
    const body = delivery(account.uri, 'invitee.created', { uri: invitee('I1') })

    expect((await post(root, body)).status).toBe(200)
    expect(sent).toHaveLength(1)
    const bia = await connect(root, 'bia')
    const before = calendly.subscriptions.find((s) => s.user === bia.account.uri)!.uri

    expect(
      await syncDueHooks(
        { fetch: calendly.fetch, baseUrl: BASE },
        new Date(later.getTime() + RECHECK_MS + 60_000),
      ),
    ).toBeGreaterThan(0)
    expect(calendly.subscriptions.find((s) => s.user === bia.account.uri)?.uri).toBe(before)
  })
})

describe('Calendly notice signatures and wording', () => {
  const body = '{"event":"invitee.created"}'
  const now = 1_766_000_000_000

  test('only the right key, recent enough, signs a body', () => {
    const at = now / 1000

    expect(signedBy(sign('k', body, at), body, 'k', now)).toBe(true)
    expect(signedBy(sign('k', body, at), `${body} `, 'k', now)).toBe(false)
    expect(signedBy(sign('k', body, at - 301), body, 'k', now)).toBe(false)
    expect(signedBy(sign('k', body, at + 301), body, 'k', now)).toBe(false)
    expect(signedBy(`t=${String(at)},v1=zz`, body, 'k', now)).toBe(false)
    expect(
      signedBy(`${sign('x', body, at)},${sign('k', body, at).split(',')[1]!}`, body, 'k', now),
    ).toBe(true)
  })

  test('the phone line is worded in the person’s language and the account’s time zone', () => {
    const notice = {
      kind: 'rescheduled',
      guest: 'Ana',
      eventName: 'Conversa de 30 min',
      start: '2026-12-23T15:00:00.000Z',
      previousStart: '2026-12-22T13:00:00.000Z',
      timezone: 'America/Sao_Paulo',
    } as CalendlyNotice
    const alert = noticeAlert(notice, 'pt-BR')

    expect(alert.title).toBe('Reunião remarcada no Calendly')
    expect(alert.body).toContain('Ana · Conversa de 30 min · ')
    expect(alert.body).toContain('10:00')
    expect(alert.body).toContain('12:00')
    expect(noticeAlert({ ...notice, kind: 'booked', previousStart: null }, 'en').title).toBe(
      'New Calendly booking',
    )
  })
})
