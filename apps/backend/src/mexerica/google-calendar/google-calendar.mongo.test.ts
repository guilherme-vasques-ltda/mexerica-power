import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { errorHandler } from '@/lib/errors'
import { Hono } from 'hono'

import { managedConnections } from '../connection-policy-routes'
import { mongoConnectionPolicyStore } from '../connection-policy-store'

import { agentAccessTokenFor, agentCalendarEnabled, sweepAgentGrants } from './agent-auth'
import { AGENT_SCOPES } from './agent-config'
import {
  completeAgentConsent,
  disconnectAgent,
  finishAgentCallback,
  startAgentConsent,
} from './agent-consent'
import { disconnectAccount, listAccounts, retryRevocations, updateAccount } from './connections'
import { reconcileDepartures, revokeGoogleCalendarOnDeparture } from './departures'
import { createEventFor, deleteEventFor, updateEventFor } from './event-changes'
import { calendarsFor, eventsFor } from './events'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { fakeGoogle } from './google.fixture'
import { googleCalendarConnections, googleCalendarPending } from './store'
import { accessTokenFor } from './tokens'
import { createGoogleCalendarRoutes } from './routes'
import { calendarToolModule } from './tools'

import type { CalendarActor, Owner } from './events-model'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const saved = config.mexericaGoogleCalendar
const publicUrl = config.agent.publicBackendUrl
const PERSON = { kind: 'person' } as const
const BOT: CalendarActor = { kind: 'bot', botId: 'bot-session-1' }

let google: ReturnType<typeof fakeGoogle>
const deps = () => ({ fetch: google.fetch })

async function seedTeam(entries: { userId: string; ended?: boolean }[]) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Teste',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry, at) => ({
      userId: new ObjectId(entry.userId),
      role: 'MEMBER',
      joinedAt: new Date(at),
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function connect(sub = 'sub-ana', user = userId) {
  const started = await startSignIn({ teamId, userId: user, initiator }, deps())
  const back = google.approve(started.authorizeUrl, sub)
  const callback = await finishCallback(back, deps())

  if (!('code' in callback)) throw new Error(callback.error)

  return completeSignIn({ teamId, userId: user, ...callback, initiator }, deps())
}

const agentOwner = (id: string) => ({
  teamId,
  userId,
  membership: 0,
  id: new ObjectId(id),
  initiator,
  sessionId: 'test-session',
})

function enableAgent() {
  Object.assign(config.mexericaGoogleCalendar, {
    agentEnabled: true,
    agentClientId: 'test-agent-client.apps.example',
    agentClientSecret: 'test-agent-fixture',
  })
}

async function approveAgent(owner: ReturnType<typeof agentOwner>) {
  const { authorizeUrl } = await startAgentConsent(owner, deps())
  const callback = await finishAgentCallback(google.approve(authorizeUrl, 'sub-ana'), deps())

  if (!('code' in callback)) throw new Error(callback.error)

  return callback
}

const owner = (): Owner => ({ teamId, userId, membership: 0 })
const iso = (day: number, hour: number) =>
  `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00-03:00`

// Real Mongo, never the default database; Google is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Google Calendar on MongoDB', () => {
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
    config.agent.publicBackendUrl = publicUrl
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaGoogleCalendar = {
      ...saved,
      enabled: true,
      clientId: 'test-client.apps.example',
      clientSecret: 'test-secret',
      agentEnabled: false,
      agentClientId: undefined,
      agentClientSecret: undefined,
      encryptionKey: 'a'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    google = fakeGoogle()
    google.account('sub-ana', 'ana@example.com')
    google.account('sub-ana-work', 'ana@trabalho.example')
    await googleCalendarConnections().deleteMany({})
    await googleCalendarPending().deleteMany({})
    await db().collection('mexerica_connection_policies').deleteMany({})
    await seedTeam([{ userId }, { userId: otherId }])
  })

  test('the sign-in asks only for calendar scopes and returns to the fixed callback', async () => {
    const { authorizeUrl } = await startSignIn({ teamId, userId, initiator }, deps())
    const url = new URL(authorizeUrl)

    expect(url.origin).toBe('https://accounts.google.com')
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.example.test/mexerica/google-calendar/oauth/callback',
    )
    expect(
      url.searchParams
        .get('scope')
        ?.split(' ')
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      [
        'email',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events',
        'openid',
      ].sort((a, b) => a.localeCompare(b)),
    )
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorizeUrl).not.toContain('gmail')
    expect(authorizeUrl).not.toContain('drive')
  })

  test('connects, stores the grant sealed, and never returns a token', async () => {
    const view = await connect()

    expect(view.email).toBe('ana@example.com')
    expect(JSON.stringify(view)).not.toContain('access-')
    const row = await googleCalendarConnections().findOne({ teamId, userId })

    expect(row?.subject).toBe('sub-ana')
    expect(JSON.stringify(row)).not.toContain('refresh-')
    expect(row?.grant?.alg).toBe('A256GCM')
  })

  test('the Bot opt-in is independent of credentials and fails closed without a dedicated client', async () => {
    const account = agentOwner((await connect()).id)
    const row = (await googleCalendarConnections().findOne({ _id: account.id }))!

    Object.assign(config.mexericaGoogleCalendar, {
      agentClientId: 'test-agent-client.apps.example',
      agentClientSecret: 'test-agent-fixture',
    })
    expect(agentCalendarEnabled()).toBe(false)
    await expect(startAgentConsent(account, deps())).rejects.toMatchObject({
      code: 'google_calendar_unavailable',
    })
    config.mexericaGoogleCalendar.agentEnabled = true
    config.mexericaGoogleCalendar.agentClientSecret = undefined
    expect(agentCalendarEnabled()).toBe(true)
    await expect(agentAccessTokenFor(row, deps())).rejects.toMatchObject({
      code: 'google_calendar_unavailable',
    })
    enableAgent()
    config.mexericaGoogleCalendar.agentClientId = config.mexericaGoogleCalendar.clientId
    await expect(startAgentConsent(account, deps())).rejects.toMatchObject({
      code: 'google_calendar_unavailable',
    })
    expect((await googleCalendarConnections().findOne({ _id: account.id }))!.agent).toBeUndefined()
  })

  test('separate read-only PKCE consent preserves the manual grant and requires the same person, session and account', async () => {
    enableAgent()
    const account = agentOwner((await connect()).id)
    const other = agentOwner((await connect('sub-ana-work')).id)
    const original = (await googleCalendarConnections().findOne({ _id: account.id }))!
    const manual = await accessTokenFor(account.id, deps())
    const { authorizeUrl } = await startAgentConsent(account, deps())
    const url = new URL(authorizeUrl)
    const back = google.approve(authorizeUrl, 'sub-ana')

    expect(url.searchParams.get('scope')?.split(' ')).toEqual([...AGENT_SCOPES])
    expect(url.searchParams.get('client_id')).not.toBe(config.mexericaGoogleCalendar.clientId!)
    expect(url.searchParams.get('redirect_uri')).toEndWith('/google-calendar/agent/oauth/callback')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(await finishCallback(back, deps())).toHaveProperty('error')
    const callback = await finishAgentCallback(back, deps())

    expect('code' in callback).toBe(true)
    if (!('code' in callback)) throw new Error(callback.error)
    expect(callback.code).not.toBe(back.code)
    expect(await finishAgentCallback(back, deps())).toHaveProperty('error')
    for (const wrong of [
      { id: other.id },
      { userId: otherId },
      { teamId: new ObjectId().toHexString() },
      { sessionId: 'other-test-session' },
      { initiator: 'x'.repeat(43) },
    ]) {
      await expect(
        completeAgentConsent({ ...account, ...callback, ...wrong }, deps()),
      ).rejects.toMatchObject({
        code: 'google_calendar_not_ready',
      })
    }
    const view = await completeAgentConsent({ ...account, ...callback }, deps())

    expect(view.agentStatus).toBe('active')
    expect(JSON.stringify(view)).not.toContain('access-')
    await expect(completeAgentConsent({ ...account, ...callback }, deps())).rejects.toThrow()
    const row = (await googleCalendarConnections().findOne({ _id: account.id }))!
    const bearer = await agentAccessTokenFor(row, deps())

    expect(bearer).not.toBe(manual)
    expect(JSON.stringify(row)).not.toContain(bearer)
    expect(row.grant).toEqual(original.grant)
    expect(row.generation).toBe(original.generation)
    expect(await disconnectAgent(account, deps())).toEqual({ revoked: true })
    expect(google.revoked).toHaveLength(1)
    expect((await listAccounts(owner()))[0]?.agentStatus).toBe('not_connected')
    await expect(agentAccessTokenFor(row, deps())).rejects.toMatchObject({
      code: 'google_calendar_reconnect',
    })
    expect(await accessTokenFor(account.id, deps())).toBe(manual)
    expect(await calendarsFor(owner(), account.id.toHexString(), deps())).toHaveLength(3)
    const replacement = await approveAgent(account)

    await completeAgentConsent({ ...account, ...replacement }, deps())
    await expect(agentAccessTokenFor(row, deps())).rejects.toMatchObject({
      code: 'google_calendar_reconnect',
    })
  })

  test('wrong Google subject and too broad or incomplete scope sets never become Bot grants', async () => {
    enableAgent()
    const account = agentOwner((await connect()).id)

    for (const attempt of [
      { subject: 'sub-ana-work', scopes: [...AGENT_SCOPES], error: 'google_calendar_not_found' },
      {
        subject: 'sub-ana',
        scopes: [...AGENT_SCOPES.slice(0, -1)],
        error: 'google_calendar_wrong_scopes',
      },
      {
        subject: 'sub-ana',
        scopes: [...AGENT_SCOPES, 'https://www.googleapis.com/auth/drive'],
        error: 'google_calendar_wrong_scopes',
      },
    ]) {
      const { authorizeUrl } = await startAgentConsent(account, deps())

      google.grantScopes(attempt.scopes)
      expect(
        await finishAgentCallback(google.approve(authorizeUrl, attempt.subject), deps()),
      ).toEqual({
        error: attempt.error,
      })
      expect(
        (await googleCalendarConnections().findOne({ _id: account.id }))?.agent,
      ).toBeUndefined()
    }
    expect(google.revoked).toHaveLength(3)
    expect(await calendarsFor(owner(), account.id.toHexString(), deps())).toHaveLength(3)
  })

  test('an unclaimed Bot consent expires and cannot attach after manual disconnect and reconnect', async () => {
    enableAgent()
    const account = agentOwner((await connect()).id)
    const callback = await approveAgent(account)

    await sweepAgentGrants({ ...deps(), now: () => Date.now() + 15 * 60_000 })
    expect(google.revoked).toHaveLength(1)
    await expect(completeAgentConsent({ ...account, ...callback }, deps())).rejects.toThrow()
    const second = await approveAgent(account)

    expect(await disconnectAccount({ ...account, id: account.id.toHexString() }, deps())).toEqual({
      revoked: true,
    })
    const replacement = agentOwner((await connect()).id)

    expect(google.revoked).toHaveLength(3)
    expect(await googleCalendarConnections().findOne({ _id: account.id })).toBeNull()
    await expect(completeAgentConsent({ ...replacement, ...second }, deps())).rejects.toThrow()
    expect((await listAccounts(owner()))[0]?.agentStatus).toBe('not_connected')
  })

  test('a Google exchange finishing after manual disconnect cannot restore either connection', async () => {
    enableAgent()
    const account = agentOwner((await connect()).id)
    const { authorizeUrl } = await startAgentConsent(account, deps())
    const entered = Promise.withResolvers<void>()
    const unblock = Promise.withResolvers<void>()
    const exchange = finishAgentCallback(google.approve(authorizeUrl, 'sub-ana'), {
      fetch: async (url, init) => {
        if (new URL(url).pathname === '/token') {
          entered.resolve()
          await unblock.promise
        }

        return google.fetch(url, init)
      },
    })
    let replacement: Awaited<ReturnType<typeof connect>>

    try {
      await entered.promise
      const disconnected = await disconnectAccount(
        { ...account, id: account.id.toHexString() },
        deps(),
      )

      expect(disconnected).toEqual({ revoked: false })
      expect(await listAccounts(owner())).toEqual([])
      replacement = await connect()
    } finally {
      unblock.resolve()
    }
    expect(await exchange).toEqual({ error: 'google_calendar_not_found' })
    expect(google.revoked).toHaveLength(2)
    expect(await googleCalendarConnections().findOne({ _id: account.id })).toBeNull()
    expect((await listAccounts(owner()))[0]?.agentStatus).toBe('not_connected')
    expect(await calendarsFor(owner(), replacement.id, deps())).toHaveLength(3)
  })

  test('refresh uses only the Bot credential and an invalid refresh scope stops Bot access without touching manual access', async () => {
    enableAgent()
    const account = agentOwner((await connect()).id)
    const callback = await approveAgent(account)

    await completeAgentConsent({ ...account, ...callback }, deps())
    const row = (await googleCalendarConnections().findOne({ _id: account.id }))!
    const previous = await agentAccessTokenFor(row, deps())
    const later = Date.now() + 3_600_000
    const renewed = await agentAccessTokenFor(row, { ...deps(), now: () => later })

    expect(renewed).not.toBe(previous)
    google.grantScopes([...AGENT_SCOPES, 'https://www.googleapis.com/auth/drive'])
    await expect(
      agentAccessTokenFor(row, { ...deps(), now: () => later + 3_600_000 }),
    ).rejects.toMatchObject({
      code: 'google_calendar_reconnect',
    })
    expect(google.revoked).toHaveLength(1)
    expect(await calendarsFor(owner(), account.id.toHexString(), deps())).toHaveLength(3)
  })

  test('a state is used once, and another app instance cannot claim the sign-in', async () => {
    const started = await startSignIn({ teamId, userId, initiator }, deps())
    const back = google.approve(started.authorizeUrl, 'sub-ana')
    const first = await finishCallback(back, deps())

    expect('code' in first).toBe(true)
    expect(await finishCallback(back, deps())).toEqual({ error: 'google_calendar_not_found' })
    if (!('code' in first)) return
    await expect(
      completeSignIn({ teamId, userId, ...first, initiator: 'x'.repeat(43) }, deps()),
    ).rejects.toThrow()
    await expect(
      completeSignIn({ teamId, userId: otherId, ...first, initiator }, deps()),
    ).rejects.toThrow()
    expect((await completeSignIn({ teamId, userId, ...first, initiator }, deps())).email).toBe(
      'ana@example.com',
    )
  })

  test('without the calendar boxes ticked nothing is kept and the grant is revoked', async () => {
    google.grantScopes(['openid', 'email'])
    const started = await startSignIn({ teamId, userId, initiator }, deps())
    const result = await finishCallback(google.approve(started.authorizeUrl, 'sub-ana'), deps())

    expect(result).toEqual({ error: 'google_calendar_wrong_scopes' })
    expect(google.revoked).toHaveLength(1)
    expect(await googleCalendarConnections().countDocuments({})).toBe(0)
  })

  test('two Google accounts per person; the same account again replaces, keeping its choices', async () => {
    const first = await connect('sub-ana')

    await connect('sub-ana-work')
    await updateAccount(
      { teamId, userId, id: first.id },
      { label: 'Pessoal', hiddenCalendarIds: ['sub-ana-family'] },
    )
    const again = await connect('sub-ana')
    const list = await listAccounts(owner())

    expect(list).toHaveLength(2)
    expect(again.label).toBe('Pessoal')
    expect(again.hiddenCalendarIds).toEqual(['sub-ana-family'])
    expect(google.revoked).toHaveLength(1)
  })

  test('disconnect revokes at Google; an unconfirmed revocation is retried', async () => {
    const view = await connect()

    google.setRevokeFails(true)
    expect(await disconnectAccount({ teamId, userId, id: view.id }, deps())).toEqual({
      revoked: false,
    })
    expect(await listAccounts(owner())).toEqual([])
    await googleCalendarConnections().updateOne({}, { $set: { 'revoke.nextAt': new Date(0) } })
    google.setRevokeFails(false)
    await retryRevocations(deps())
    expect(google.revoked).toHaveLength(1)
    expect(await googleCalendarConnections().countDocuments({})).toBe(0)
  })

  test('someone else cannot see, change or disconnect the account', async () => {
    const view = await connect()
    const stranger = { teamId, userId: otherId, membership: 0 }

    expect(await listAccounts(stranger)).toEqual([])
    await expect(calendarsFor(stranger, view.id, deps())).rejects.toThrow()
    await expect(
      disconnectAccount({ teamId, userId: otherId, id: view.id }, deps()),
    ).rejects.toThrow()
  })

  test('leaving the team revokes and removes the connection', async () => {
    await connect()
    await revokeGoogleCalendarOnDeparture(teamId, userId, deps())
    expect(await googleCalendarConnections().countDocuments({ userId })).toBe(0)
    expect(google.revoked).toHaveLength(1)
  })

  test('a connection of someone already gone is swept', async () => {
    await connect()
    await seedTeam([{ userId, ended: true }, { userId: otherId }])
    expect(await reconcileDepartures(deps())).toBe(1)
    expect(await googleCalendarConnections().countDocuments({})).toBe(0)
  })

  test('the person reads every calendar; a Bot only those not hidden from Bots', async () => {
    const view = await connect()

    google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Dentista',
      start: { dateTime: iso(19, 10) },
      end: { dateTime: iso(19, 11) },
    })
    google.addEvent('sub-ana', 'sub-ana-family', {
      summary: 'Jantar',
      start: { dateTime: iso(19, 20) },
      end: { dateTime: iso(19, 22) },
    })
    await updateAccount({ teamId, userId, id: view.id }, { hiddenCalendarIds: ['sub-ana-family'] })
    const window = { from: iso(18, 0), to: iso(25, 0) }
    const mine = await eventsFor(owner(), window, PERSON, deps())
    const bots = await eventsFor(owner(), window, BOT, deps())

    expect(mine.events.map((event) => event.title).sort((a, b) => a.localeCompare(b))).toEqual([
      'Dentista',
      'Jantar',
    ])
    expect(bots.events.map((event) => event.title)).toEqual(['Dentista'])
    expect(bots.sources[0]?.status).toBe('complete')
    await expect(
      createEventFor(
        owner(),
        { accountId: view.id, calendarId: 'sub-ana-family' },
        { title: 'X', start: iso(20, 9), end: iso(20, 10) },
        BOT,
        deps(),
      ),
    ).rejects.toThrow()
  })

  test('a window over 62 days is refused', async () => {
    await connect()
    await expect(
      eventsFor(owner(), { from: iso(1, 0), to: '2027-03-01T00:00:00Z' }, PERSON, deps()),
    ).rejects.toThrow()
  })

  test('a Bot creates, moves and deletes its own events, and Google sends nobody anything', async () => {
    const view = await connect()
    const target = { accountId: view.id, calendarId: 'sub-ana-main' }
    const created = await createEventFor(
      owner(),
      target,
      { title: 'Foco', start: iso(20, 9), end: iso(20, 10) },
      BOT,
      deps(),
    )
    const moved = await updateEventFor(
      owner(),
      { ...target, eventId: created.id },
      { start: iso(20, 14), end: iso(20, 15) },
      BOT,
      deps(),
    )

    expect(moved.start).toBe(iso(20, 14))
    expect(await deleteEventFor(owner(), { ...target, eventId: created.id }, BOT, deps())).toEqual({
      deleted: true,
    })
    const writes = google.calls.filter(
      (call) => call.method !== 'GET' && call.url.includes('/events'),
    )

    expect(writes.every((call) => call.sendUpdates === 'none')).toBe(true)
    expect(writes.filter((call) => call.method !== 'POST').every((call) => call.ifMatch)).toBe(true)
  })

  test('a Bot never invites anyone nor changes the guest list', async () => {
    const view = await connect()
    const target = { accountId: view.id, calendarId: 'sub-ana-main' }
    const shared = google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Reunião',
      start: { dateTime: iso(21, 10) },
      end: { dateTime: iso(21, 11) },
      organizer: { email: 'ana@example.com', self: true },
      attendees: [{ email: 'ana@example.com', self: true }, { email: 'bruno@example.com' }],
    })

    await expect(
      createEventFor(
        owner(),
        target,
        { title: 'X', start: iso(20, 9), end: iso(20, 10), attendees: ['carla@example.com'] },
        BOT,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'google_calendar_person_only' })
    await expect(
      updateEventFor(
        owner(),
        { ...target, eventId: shared.id },
        { attendees: ['bruno@example.com', 'carla@example.com'] },
        BOT,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'google_calendar_person_only' })
    await expect(
      updateEventFor(owner(), { ...target, eventId: shared.id }, { attendees: [] }, BOT, deps()),
    ).rejects.toMatchObject({ code: 'google_calendar_person_only' })
  })

  test('a Bot never deletes an event other people are on; the person can, and Google tells them', async () => {
    const view = await connect()
    const target = { accountId: view.id, calendarId: 'sub-ana-main' }
    const shared = google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Reunião',
      start: { dateTime: iso(21, 10) },
      end: { dateTime: iso(21, 11) },
      attendees: [{ email: 'ana@example.com', self: true }, { email: 'bruno@example.com' }],
    })

    await expect(
      deleteEventFor(owner(), { ...target, eventId: shared.id }, BOT, deps()),
    ).rejects.toMatchObject({
      code: 'google_calendar_person_only',
    })
    expect(
      await deleteEventFor(owner(), { ...target, eventId: shared.id }, PERSON, deps()),
    ).toEqual({ deleted: true })
    expect(google.calls.at(-1)?.sendUpdates).toBe('all')
  })

  test('the person invites people in the app, and Google sends the invitation', async () => {
    const view = await connect()
    const created = await createEventFor(
      owner(),
      { accountId: view.id, calendarId: 'sub-ana-main' },
      { title: 'Almoço', start: iso(22, 12), end: iso(22, 13), attendees: ['bruno@example.com'] },
      PERSON,
      deps(),
    )

    expect(created.attendees.map((attendee) => attendee.email)).toEqual(['bruno@example.com'])
    expect(google.calls.at(-1)?.sendUpdates).toBe('all')
  })

  /** The app's own route for a new event, over the simulated Google; `fail` loses its answers. */
  function appSaves(accountId: string) {
    const root = new Hono()
    const net = { fail: (_method: string, _url: string) => false }

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId' as never, userId as never)
      c.set('sessionId' as never, 'app-session' as never)
      c.set('teamId' as never, teamId as never)
      await next()
    })
    root.route(
      '/g',
      createGoogleCalendarRoutes({
        fetch: async (url, init) => {
          const answer = await google.fetch(url, init)

          if (net.fail(init.method ?? 'GET', url)) throw new Error('connection reset')

          return answer
        },
      }).team,
    )
    const save = async (newId?: string, change: object = {}, calendarId = 'sub-ana-main') => {
      const query = newId === undefined ? '' : `?newId=${newId}`
      const res = await root.request(
        `/g/accounts/${accountId}/calendars/${calendarId}/events${query}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            title: 'Almoço',
            start: iso(22, 12),
            end: iso(22, 13),
            allDay: false,
            attendees: ['bruno@example.com'],
            ...change,
          }),
        },
      )
      const body = (await res.json()) as { id?: string; title?: string; error?: { code: string } }

      return { status: res.status, body }
    }

    return { net, save }
  }
  const NEW_ID = '0123456789abcdef0123456789abcdef'
  const anaEvents = () =>
    google.accounts
      .get('sub-ana')!
      .events.get('sub-ana-main')!
      .filter((event) => event.status !== 'cancelled')

  test('a save repeated after a lost answer gives the event back and invites nobody twice', async () => {
    const view = await connect()
    const { net, save } = appSaves(view.id)

    net.fail = (method, url) => method === 'POST' && url.includes('/events')
    expect((await save(NEW_ID)).body.error?.code).toBe('google_calendar_failed')
    expect(anaEvents()).toHaveLength(1)
    // Google writes the same instant in the calendar's own offset.
    Object.assign(anaEvents()[0]!, { start: { dateTime: '2026-12-22T15:00:00Z' } })
    net.fail = () => false
    const again = await save(NEW_ID)

    expect(anaEvents()).toHaveLength(1)
    expect(again).toMatchObject({
      status: 200,
      body: {
        id: NEW_ID,
        title: 'Almoço',
        canEdit: true,
        attendees: [{ email: 'bruno@example.com' }],
      },
    })
    // Not knowing whether it is there, the server makes nothing.
    net.fail = (method, url) => method === 'GET' && url.includes('/events/')
    expect((await save(NEW_ID)).body.error?.code).toBe('google_calendar_failed')
    expect(anaEvents()).toHaveLength(1)
  })

  test('two saves of the same event at once make one event', async () => {
    const view = await connect()
    const { save } = appSaves(view.id)
    const both = await Promise.all([save(NEW_ID), save(NEW_ID)])

    expect(both.map(({ status, body }) => [status, body.id])).toEqual([
      [200, NEW_ID],
      [200, NEW_ID],
    ])
    expect(anaEvents()).toHaveLength(1)
  })

  test('a save repeated after its event was deleted makes a new one', async () => {
    const view = await connect()
    const { save } = appSaves(view.id)

    await save(NEW_ID)
    await deleteEventFor(
      owner(),
      { accountId: view.id, calendarId: 'sub-ana-main', eventId: NEW_ID },
      PERSON,
      deps(),
    )
    expect(anaEvents()).toHaveLength(0)
    const remade = await save(NEW_ID)

    expect(remade.status).toBe(200)
    expect(remade.body.id).not.toBe(NEW_ID)
    expect(anaEvents()).toHaveLength(1)
  })

  test('the id of an event other than the one being saved never gives that event', async () => {
    const view = await connect()
    const { save } = appSaves(view.id)
    const other = google.addEvent('sub-ana', 'sub-ana-main', {
      id: NEW_ID,
      summary: 'Consulta',
      start: { dateTime: iso(22, 12) },
      end: { dateTime: iso(22, 13) },
      attendees: [{ email: 'bruno@example.com' }],
    })
    const same = { summary: 'Almoço' }

    for (const difference of [
      {},
      { ...same, start: { dateTime: iso(22, 11) } },
      { ...same, end: { dateTime: iso(22, 14) } },
      { ...same, attendees: [] },
    ]) {
      const kept = { ...other, ...difference }

      google.accounts.get('sub-ana')!.events.set('sub-ana-main', [kept])
      const made = await save(NEW_ID)

      expect(made.status).toBe(200)
      expect(made.body.title).toBe('Almoço')
      expect(made.body.id).not.toBe(NEW_ID)
      expect(anaEvents()).toHaveLength(2)
      expect(anaEvents()[0]).toEqual(kept)
    }
  })

  test('an id is no way into a calendar the person cannot change', async () => {
    const view = await connect()
    const { save } = appSaves(view.id)
    const theirs = await connect('sub-ana-work', otherId)

    google.addEvent('sub-ana', 'sub-ana-holidays', {
      id: NEW_ID,
      summary: 'Almoço',
      start: { dateTime: iso(22, 12) },
      end: { dateTime: iso(22, 13) },
    })
    google.calls.length = 0
    expect((await save(NEW_ID, { attendees: [] }, 'sub-ana-holidays')).body.error?.code).toBe(
      'google_calendar_read_only',
    )
    expect((await appSaves(theirs.id).save(NEW_ID, {}, 'sub-ana-work-main')).status).toBe(404)
    expect(google.calls.filter((call) => call.url.includes('/events'))).toEqual([])
  })

  test('an app that sends no id saves as before, and anything that is not one is refused', async () => {
    const view = await connect()
    const { save } = appSaves(view.id)

    expect((await save()).status).toBe(200)
    expect((await save()).status).toBe(200)
    expect(anaEvents()).toHaveLength(2)
    for (const bad of [
      '',
      'evt1',
      NEW_ID.slice(1),
      `${NEW_ID}0`,
      NEW_ID.toUpperCase(),
      `${NEW_ID.slice(1)}z`,
      `${NEW_ID.slice(1)}%2F`,
    ])
      expect((await save(bad)).body.error?.code).toBe('validation_error')
    expect(anaEvents()).toHaveLength(2)
  })

  test('a Bot leaves a whole repeating series alone', async () => {
    const view = await connect()
    const series = google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Academia',
      start: { dateTime: iso(19, 7) },
      end: { dateTime: iso(19, 8) },
      recurrence: ['RRULE:FREQ=WEEKLY'],
    })
    const target = { accountId: view.id, calendarId: 'sub-ana-main', eventId: series.id }

    await expect(deleteEventFor(owner(), target, BOT, deps())).rejects.toMatchObject({
      code: 'google_calendar_series',
    })
    await expect(
      updateEventFor(owner(), target, { title: 'Y' }, BOT, deps()),
    ).rejects.toMatchObject({
      code: 'google_calendar_series',
    })
  })

  test('a read-only calendar is never written', async () => {
    const view = await connect()

    await expect(
      createEventFor(
        owner(),
        { accountId: view.id, calendarId: 'sub-ana-holidays' },
        { title: 'X', start: iso(20, 9), end: iso(20, 10) },
        PERSON,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'google_calendar_read_only' })
  })

  test("the Bot's saved permissions on the account apply: read only blocks every change", async () => {
    const view = await connect()

    await db()
      .collection('mexerica_connection_policies')
      .insertOne({
        teamId,
        botId: 'bot-session-1',
        connection: `google-calendar:${view.id}`,
        mode: 'selected',
        effects: ['read'],
        revision: 1,
        updatedBy: userId,
        updatedAt: new Date(),
      })
    const read = await eventsFor(owner(), { from: iso(18, 0), to: iso(25, 0) }, BOT, deps())

    expect(read.sources).toHaveLength(1)
    await expect(
      createEventFor(
        owner(),
        { accountId: view.id, calendarId: 'sub-ana-main' },
        { title: 'X', start: iso(20, 9), end: iso(20, 10) },
        BOT,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'connection_policy_denied' })
  })

  test("each Google account is its own connection in the Bots' permissions", async () => {
    const first = await connect('sub-ana')
    const work = await connect('sub-ana-work')

    await updateAccount({ teamId, userId, id: work.id }, { label: 'Trabalho' })
    const calendars = (await managedConnections(userId, teamId, 'MEMBER')).filter(
      ({ service }) => service === 'google-calendar',
    )

    expect(calendars).toEqual([
      expect.objectContaining({
        connection: `google-calendar:${first.id}`,
        source: 'personal',
        name: 'ana@example.com',
        account: 'ana@example.com',
        reach: 'dispatch',
        classified: true,
      }),
      expect.objectContaining({
        connection: `google-calendar:${work.id}`,
        name: 'Trabalho',
        account: 'ana@trabalho.example',
      }),
    ])
    await mongoConnectionPolicyStore.save(
      { teamId, botId: 'bot-session-1', connection: calendars[0]?.connection ?? '' },
      { mode: 'none', effects: [] },
      0,
      userId,
    )
    const seen = await eventsFor(owner(), { from: iso(18, 0), to: iso(25, 0) }, BOT, deps())

    expect(seen.sources.map((source) => source.id)).toEqual([work.id])
    expect(
      (await managedConnections(otherId, teamId, 'MEMBER')).some(
        ({ service }) => service === 'google-calendar',
      ),
    ).toBe(false)
    config.mexericaGoogleCalendar = { ...config.mexericaGoogleCalendar, enabled: false }
    expect(
      (await managedConnections(userId, teamId, 'MEMBER')).some(
        ({ service }) => service === 'google-calendar',
      ),
    ).toBe(false)
  })

  test('the Bot tools run only in the direct chat; a group message never reaches the calendar', async () => {
    await connect()
    google.addEvent('sub-ana', 'sub-ana-main', {
      summary: 'Dentista',
      start: { dateTime: iso(19, 10) },
      end: { dateTime: iso(19, 11) },
    })
    const ctx = {
      userId,
      teamId,
      sessionId: 'bot-session-1',
      turnKey: 'turn-1',
      turnOrigin: 'user',
      locale: 'pt-BR',
    } as PreviewToolContext
    const direct = {
      sessionId: 'bot-session-1',
      userId,
      teamId,
      avatar: '05-rembrandt',
    }
    const module = (conversation: object, humanTurn = true) =>
      calendarToolModule({
        enabled: () => true,
        direct: {
          conversation: async () => conversation as never,
          humanTurn: async () => humanTurn,
          chatTurn: async () => false,
          member: async () => true,
        },
        membership: async () => 0,
        calendar: deps(),
      })
    const read = (conversation: object, humanTurn = true) =>
      module(conversation, humanTurn).handlers(ctx).calendar_events!({
        from: iso(18, 0),
        to: iso(25, 0),
      })

    const ok = await read(direct)

    expect(ok.isError).toBeFalsy()
    expect(JSON.stringify(ok)).toContain('Dentista')
    for (const group of [
      { ...direct, group: true },
      { ...direct, kind: 'channel' },
      { ...direct, participantIds: [userId, otherId] },
      { ...direct, agentSessionIds: ['other-bot'] },
      { ...direct, externalBotPrivateRoom: true },
      { ...direct, external: 'slack' },
    ]) {
      const refused = await read(group)

      expect(refused.isError).toBe(true)
      expect(JSON.stringify(refused)).not.toContain('Dentista')
    }
    // A group's text pasted as "a direct request" still is not the person's own typed turn.
    const forwarded = await read(direct, false)

    expect(forwarded.isError).toBe(true)
    expect(JSON.stringify(forwarded)).not.toContain('Dentista')
  })

  test('the person signed in to the app reads, connects, writes and disconnects through the routes', async () => {
    const view = await connect()
    const root = new Hono()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId' as never, userId as never)
      c.set('sessionId' as never, 'app-session' as never)
      c.set('teamId' as never, teamId as never)
      await next()
    })
    const routes = createGoogleCalendarRoutes(deps())

    root.route('/g', routes.team)
    root.route('/mexerica/google-calendar', routes.callback)
    const call = (method: string, path: string, body?: unknown) =>
      root.request(`/g${path === '/' ? '' : path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })

    const list = (await (await call('GET', '/')).json()) as {
      version: number
      google: { agentAuthorizationAvailable: boolean }
      accounts: { id: string; agentStatus: string }[]
    }

    expect(list.accounts.map((account) => account.id)).toEqual([view.id])
    expect(list.accounts[0]?.agentStatus).toBe('not_connected')
    expect(list.version).toBe(1)
    expect(list.google.agentAuthorizationAvailable).toBe(false)
    expect((await call('POST', '/start', { initiator, agent: true })).status).toBe(400)
    expect((await call('POST', '/start', { initiator })).status).toBe(200)
    expect((await call('GET', `/accounts/${view.id}/calendars`)).status).toBe(200)
    enableAgent()
    const agent = `/accounts/${view.id}/agent`
    const advertised = (await (await call('GET', '/')).json()) as typeof list

    expect(advertised.google.agentAuthorizationAvailable).toBe(true)
    const start = await call('POST', `${agent}/start`, { initiator })
    const setup = (await start.json()) as { authorizeUrl: string; expiresAt: string }
    const query = google.approve(setup.authorizeUrl, 'sub-ana')
    const callback = await root.request(
      `/mexerica/google-calendar/agent/oauth/callback?${new URLSearchParams(query).toString()}`,
    )
    const html = await callback.text()
    const deepLink = new URL(JSON.parse(/location\.href = ("[^"]+")/u.exec(html)![1]!) as string)

    expect(start.status).toBe(200)
    expect(callback.headers.get('cache-control')).toBe('no-store')
    expect(callback.headers.get('referrer-policy')).toBe('no-referrer')
    expect(deepLink.hostname).toBe('google-calendar-agent-callback')
    expect(deepLink.searchParams.get('code')).not.toBe(query.code)
    const completed = await call('POST', `${agent}/complete`, {
      ...Object.fromEntries(deepLink.searchParams),
      initiator,
    })

    expect(completed.status).toBe(200)
    expect(await completed.json()).toHaveProperty('agentStatus', 'active')
    config.mexericaGoogleCalendar.agentEnabled = false
    expect(await (await call('DELETE', agent)).json()).toEqual({ revoked: true })
    const created = await call('POST', `/accounts/${view.id}/calendars/sub-ana-main/events`, {
      title: 'Almoço',
      start: iso(22, 12),
      end: iso(22, 13),
      attendees: ['bruno@example.com'],
    })

    expect(created.status).toBe(200)
    const read = await call(
      'GET',
      `/events?from=${encodeURIComponent(iso(18, 0))}&to=${encodeURIComponent(iso(25, 0))}`,
    )

    expect(((await read.json()) as { events: unknown[] }).events).toHaveLength(1)
    expect((await call('DELETE', `/accounts/${view.id}`)).status).toBe(200)
  })
})
