import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { fakeCalendly } from './calendly.fixture'
import { connectAccount } from './connect'
import { disconnectAccount, listAccounts, renameAccount, setAccountBot } from './connections'
import { reconcileDepartures } from './departures'
import { availableTimesFor, createSingleUseLink, eventTypesFor } from './event-types'
import { createCalendlyRoutes } from './routes'
import { eventsFor, meetingFor } from './service'
import { calendlyConnections } from './store'
import { directChatDefaults } from '../google-calendar/direct-chat'

import { calendlyToolModule } from './tools'

import type { Owner } from './connections'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const BOT = 'calendly-bot-1'
const OTHER_BOT = 'calendly-bot-2'
const saved = config.mexericaGoogleCalendar
const savedSwitch = process.env.MEXERICA_CALENDLY
const PERSON = { kind: 'person' } as const
const bot = (botId = BOT) => ({ kind: 'bot' as const, botId })
const owner = (): Owner => ({ teamId, userId, membership: 0 })
const window = { from: '2026-12-21T00:00:00-03:00', to: '2026-12-28T00:00:00-03:00' }

let calendly: ReturnType<typeof fakeCalendly>
const deps = () => ({ fetch: calendly.fetch })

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

// Real Mongo, never the default database; Calendly is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Calendly on MongoDB', () => {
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
    await calendlyConnections().deleteMany({})
    await agentConversations().deleteMany({ sessionId: { $in: [BOT, OTHER_BOT] } })
    await agentConversations().insertMany([
      { sessionId: BOT, userId, teamId, avatar: '05-rembrandt', title: 'Agenda' },
      { sessionId: OTHER_BOT, userId: otherId, teamId, avatar: '05-rembrandt', title: 'Outro' },
    ] as never)
    await seedTeam([{ userId }, { userId: otherId }])
  })

  test('a pasted key is checked, sealed and never sent back; the same account replaces its key', async () => {
    const ana = calendly.addAccount('ana')
    const view = await connectAccount(owner(), ana.key, deps())

    expect(view).toMatchObject({ name: 'Calendly', email: 'ana@example.com', status: 'active' })
    expect(view.tokenTail).toBe(ana.key.slice(-4))
    expect(view.missingScopes).toEqual([])
    expect(JSON.stringify(view)).not.toContain(ana.key)
    const row = await calendlyConnections().findOne({})

    expect(JSON.stringify(row)).not.toContain(ana.key)
    const again = await connectAccount(owner(), ` ${ana.key} `, deps())

    expect(again.id).toBe(view.id)
    expect(await calendlyConnections().countDocuments({})).toBe(1)
  })

  test('a wrong key is refused and a key without some reads is told what it lacks', async () => {
    await expect(
      connectAccount(owner(), 'pat-does-not-exist-xxxxxxxxxxxx', deps()),
    ).rejects.toMatchObject({
      code: 'calendly_key_invalid',
    })
    await expect(connectAccount(owner(), 'short', deps())).rejects.toMatchObject({
      code: 'calendly_key_invalid',
    })
    const partial = calendly.addAccount('bia', { scopes: ['users:read', 'event_types:read'] })
    const view = await connectAccount(owner(), partial.key, deps())

    expect(view.missingScopes).toEqual(['scheduled_events:read'])
    expect(view.orgAdmin).toBeNull()
    const none = calendly.addAccount('caio', { scopes: [] })

    await expect(connectAccount(owner(), none.key, deps())).rejects.toMatchObject({
      code: 'calendly_missing_permission',
    })
  })

  test('an administrator key is flagged; names number themselves; at most 10 accounts', async () => {
    const admin = calendly.addAccount('adm', { role: 'admin' })
    const first = await connectAccount(owner(), admin.key, deps())

    expect(first.orgAdmin).toBe(true)
    const second = await connectAccount(owner(), calendly.addAccount('two').key, deps())

    expect(second.name).toBe('Calendly 2')
    expect((await renameAccount(owner(), second.id, 'calendly')).name).toBe('calendly 2')
    expect((await renameAccount(owner(), second.id, 'Vendas')).name).toBe('Vendas')
    expect((await renameAccount(owner(), second.id, null)).name).toBe('Calendly 2')
    for (let n = 3; n <= 10; n++)
      await connectAccount(owner(), calendly.addAccount(`n${String(n)}`).key, deps())
    await expect(
      connectAccount(owner(), calendly.addAccount('eleven').key, deps()),
    ).rejects.toMatchObject({ code: 'calendly_too_many' })
  })

  test('a Bot starts with no access and gets only what the person chose, one Bot at a time', async () => {
    const view = await connectAccount(owner(), calendly.addAccount('ana').key, deps())

    await expect(eventsFor(owner(), window, bot(), deps())).resolves.toEqual({
      events: [],
      sources: [],
    })
    await expect(
      createSingleUseLink(owner(), { accountId: view.id, eventTypeId: 'ET-ana' }, bot(), deps()),
    ).rejects.toMatchObject({ code: 'calendly_not_allowed' })
    await expect(setAccountBot(owner(), view.id, OTHER_BOT, ['read'])).rejects.toMatchObject({
      code: 'calendly_bot_invalid',
    })
    const allowed = await setAccountBot(owner(), view.id, BOT, ['read', 'read'])

    expect(allowed.bots).toEqual([{ botId: BOT, effects: ['read'] }])
    const read = await eventsFor(owner(), window, bot(), deps())

    expect(read.events).toHaveLength(1)
    expect(read.events[0]).toMatchObject({ id: 'E1-ana', source: 'calendly', status: 'active' })
    await expect(
      createSingleUseLink(owner(), { accountId: view.id, eventTypeId: 'ET-ana' }, bot(), deps()),
    ).rejects.toMatchObject({ code: 'calendly_not_allowed' })
    await setAccountBot(owner(), view.id, BOT, ['read', 'create'])
    const link = await createSingleUseLink(
      owner(),
      { accountId: view.id, eventTypeId: 'ET-ana' },
      bot(),
      deps(),
    )

    expect(link.bookingUrl).toStartWith('https://calendly.com/d/')
    await calendlyConnections().updateOne({ _id: new ObjectId(view.id) }, {
      $set: {
        bots: [
          { botId: BOT, effects: ['read'] },
          ...Array.from({ length: 99 }, (_, n) => ({
            botId: `full-${String(n)}`,
            effects: ['read'],
          })),
        ],
      },
    } as never)
    const atCap = await setAccountBot(owner(), view.id, BOT, ['read', 'create'])

    expect(atCap.bots).toHaveLength(100)
    expect(atCap.bots.find((grant) => grant.botId === BOT)).toEqual({
      botId: BOT,
      effects: ['read', 'create'],
    })
    await calendlyConnections().updateOne(
      { _id: new ObjectId(view.id) },
      { $set: { bots: [{ botId: BOT, effects: ['read'] }] } },
    )
    expect((await setAccountBot(owner(), view.id, BOT, [])).bots).toEqual([])
    await expect(eventsFor(owner(), window, bot(), deps())).resolves.toEqual({
      events: [],
      sources: [],
    })
  })

  test('only the account owner’s own meetings and event types are reached', async () => {
    const view = await connectAccount(
      owner(),
      calendly.addAccount('ana', { role: 'admin' }).key,
      deps(),
    )

    await expect(
      createSingleUseLink(owner(), { accountId: view.id, eventTypeId: 'ET-outra' }, PERSON, deps()),
    ).rejects.toMatchObject({ code: 'calendly_item_not_found' })
    await expect(
      availableTimesFor(
        owner(),
        { accountId: view.id, eventTypeId: 'ET-outra', from: window.from, to: window.to },
        PERSON,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'calendly_item_not_found' })
    await expect(
      meetingFor(owner(), { accountId: view.id, eventId: 'E9-outra' }, PERSON, deps()),
    ).rejects.toMatchObject({ code: 'calendly_item_not_found' })
    await expect(
      meetingFor(owner(), { accountId: view.id, eventId: '../users/me' }, PERSON, deps()),
    ).rejects.toMatchObject({ code: 'calendly_item_not_found' })
    const meeting = await meetingFor(
      owner(),
      { accountId: view.id, eventId: 'E1-ana' },
      PERSON,
      deps(),
    )

    expect(meeting.invitees[0]).toMatchObject({
      name: 'Ana Exemplo',
      rescheduleUrl: expect.stringContaining('reschedulings'),
    })
    const times = await availableTimesFor(
      owner(),
      { accountId: view.id, eventTypeId: 'ET-ana', from: window.from, to: window.to },
      PERSON,
      deps(),
    )

    expect(times.times).toEqual([
      { start: '2026-12-22T13:00:00Z', schedulingUrl: 'https://calendly.com/x/1' },
    ])
    const types = await eventTypesFor(owner(), {}, PERSON, deps())

    expect(types[0]!.eventTypes[0]).toMatchObject({ id: 'ET-ana', duration: 30 })
    await expect(
      availableTimesFor(
        owner(),
        {
          accountId: view.id,
          eventTypeId: 'ET-ana',
          from: '2026-12-01T00:00:00Z',
          to: '2027-01-15T00:00:00Z',
        },
        PERSON,
        deps(),
      ),
    ).rejects.toMatchObject({ code: 'calendly_window' })
  })

  test('a key Calendly stops accepting asks to be pasted again; a missing write is recorded', async () => {
    const ana = calendly.addAccount('ana', {
      scopes: ['users:read', 'event_types:read', 'scheduled_events:read'],
    })
    const view = await connectAccount(owner(), ana.key, deps())

    await expect(
      createSingleUseLink(owner(), { accountId: view.id, eventTypeId: 'ET-ana' }, PERSON, deps()),
    ).rejects.toMatchObject({ code: 'calendly_missing_permission' })
    expect((await listAccounts(owner()))[0]!.missingScopes).toEqual(['scheduling_links:write'])
    ana.key = 'pat-revoked-xxxxxxxxxxxxxxxxxxxxxx'
    const read = await eventsFor(owner(), window, PERSON, deps())

    expect(read.sources).toEqual([
      { kind: 'calendly', id: view.id, name: 'Calendly', status: 'unavailable' },
    ])
    expect((await listAccounts(owner()))[0]!.status).toBe('reconnect')
  })

  test('disconnecting removes the key; leaving the team removes every account', async () => {
    const view = await connectAccount(owner(), calendly.addAccount('ana').key, deps())

    await expect(disconnectAccount({ ...owner(), userId: otherId }, view.id)).rejects.toMatchObject(
      {
        code: 'calendly_not_found',
      },
    )
    await disconnectAccount(owner(), view.id)
    expect(await calendlyConnections().countDocuments({})).toBe(0)
    await connectAccount(owner(), calendly.addAccount('bia').key, deps())
    await seedTeam([{ userId, ended: true }, { userId: otherId }])
    expect(await reconcileDepartures()).toBe(1)
    expect(await calendlyConnections().countDocuments({})).toBe(0)
  })

  test('the Bot uses its tools in any conversation of the person, never someone else’s', async () => {
    const view = await connectAccount(owner(), calendly.addAccount('ana').key, deps())
    const ctx = {
      userId,
      teamId,
      sessionId: 'task-under-bot',
      locale: 'pt-BR',
    } as PreviewToolContext
    const module = (source: object | null) =>
      calendlyToolModule({
        enabled: () => true,
        source: async () => source as never,
        direct: directChatDefaults(),
        membership: async () => 0,
        calendly: deps(),
      })
    const source = { sessionId: BOT, userId, teamId }
    const call = (src: object | null, context = ctx) =>
      module(src).handlers(context).calendly_events!(window)

    expect(JSON.stringify(await call(source))).not.toContain('E1-ana')
    await setAccountBot(owner(), view.id, BOT, ['read'])
    const ok = await call(source)

    expect(ok.isError).toBeFalsy()
    expect(JSON.stringify(ok)).toContain('E1-ana')
    expect(JSON.stringify(ok)).not.toContain(calendly.accounts[0]!.key)
    expect(JSON.stringify(await call({ ...source, sessionId: OTHER_BOT }))).not.toContain('E1-ana')
    for (const refused of [
      await call({ ...source, userId: otherId }),
      await call({ ...source, archivedAt: new Date() }),
      await call(null),
      await call(source, { ...ctx, conversationOwnerUserId: otherId }),
      await call(source, { ...ctx, bergaRole: 'leader' }),
    ]) {
      expect(refused.isError).toBe(true)
      expect(JSON.stringify(refused)).not.toContain('E1-ana')
    }
    const accounts = await module(source).handlers(ctx).calendly_accounts!({})

    expect(JSON.stringify(accounts)).toContain('"allowed":["read"]')
    process.env.MEXERICA_CALENDLY = 'false'
    expect(calendlyToolModule().definitions).toHaveLength(0)
  })

  test('the person signed in to the app manages the accounts through the routes; tokens are refused', async () => {
    const ana = calendly.addAccount('ana')
    const root = new Hono()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      const kind = c.req.header('x-test')

      c.set('userId' as never, userId)
      c.set('teamId' as never, teamId)
      if (kind !== 'cli') c.set('sessionId' as never, 'app-session')
      if (kind === 'cli') c.set('cliToken' as never, true as never)
      await next()
    })
    root.route('/', createCalendlyRoutes(deps()).team)
    const send = (method: string, path: string, body?: unknown, kind = 'app') =>
      root.request(path, {
        method,
        headers: { 'content-type': 'application/json', 'x-test': kind },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })

    const empty = (await (await send('GET', '/')).json()) as {
      available: boolean
      accounts: unknown[]
    }

    expect(empty).toMatchObject({ available: true, accounts: [] })
    const created = await send('POST', '/accounts', { key: ana.key })
    const view = (await created.json()) as { id: string }

    expect(created.status).toBe(200)
    expect(JSON.stringify(view)).not.toContain(ana.key)
    expect(
      (await send('PUT', `/accounts/${view.id}/bots/${BOT}`, { effects: ['read'] })).status,
    ).toBe(200)
    expect(
      (await send('PUT', `/accounts/${view.id}/bots/${BOT}`, { effects: ['read'] }, 'cli')).status,
    ).toBe(403)
    expect((await send('POST', '/accounts', { key: ana.key }, 'cli')).status).toBe(403)
    expect((await send('PATCH', `/accounts/${view.id}`, { name: 'Vendas' })).status).toBe(200)
    expect(
      (
        await send(
          'GET',
          `/events?from=${encodeURIComponent(window.from)}&to=${encodeURIComponent(window.to)}`,
        )
      ).status,
    ).toBe(200)
    expect((await send('DELETE', `/accounts/${view.id}`)).status).toBe(200)
    process.env.MEXERICA_CALENDLY = 'off'
    expect((await send('POST', '/accounts', { key: ana.key })).status).toBe(404)
    expect(await (await send('GET', '/')).json()).toMatchObject({ available: false, accounts: [] })
  })
})
