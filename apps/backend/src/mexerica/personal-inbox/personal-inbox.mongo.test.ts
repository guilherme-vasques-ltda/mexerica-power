import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { Hono } from 'hono'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { PERSONAL_INBOX_TEAM_DATA } from '../team-data/personal-inbox-data'

import { disconnect } from './accounts'
import { reconcileInboxDepartures, removePersonalInboxOnDeparture } from './departures'
import { fakeItem, fakeProvider } from './fake-provider.fixture'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { contextOf, inboxOf } from './list'
import { setMark } from './marks'
import { registerInboxProvider } from './providers'
import { createPersonalInboxRoutes } from './routes'
import { inboxAccounts, inboxMarks, inboxPending, ready } from './store'
import { InboxError } from './types'

import type { Owner } from './store'

const testUri = process.env.TEST_MONGODB_URI
const teamA = new ObjectId().toHexString()
const teamB = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const who = (userId: string, teamId = teamA): Owner => ({ teamId, userId, membership: 0 })
const saved = {
  calendar: config.mexericaGoogleCalendar,
  url: config.agent.publicBackendUrl,
  inbox: process.env.MEXERICA_PERSONAL_INBOX,
}

let asana: ReturnType<typeof fakeProvider>
let slack: ReturnType<typeof fakeProvider>
let unregister: (() => void)[] = []

async function seedTeam(teamId: string, members: string[], ended: string[] = []) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Exemplo',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: members.map((userId, at) => ({
      userId: new ObjectId(userId),
      role: 'MEMBER',
      joinedAt: new Date(at),
      ...(ended.includes(userId) ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function approved(owner: Owner, code: string, source: 'asana' | 'slack' = 'asana') {
  const { teamId, userId } = owner
  const started = await startSignIn({ teamId, userId, source, initiator })
  const state = new URL(started.authorizeUrl).searchParams.get('state')!
  const back = await finishCallback({ state, code })

  if ('error' in back) throw new Error(back.error)

  return { teamId, userId, initiator, ...back }
}

const connect = async (owner: Owner, code: string, source: 'asana' | 'slack' = 'asana') =>
  (await completeSignIn(await approved(owner, code, source))).accountId

const keys = async (owner: Owner) => (await inboxOf(owner)).items.map((item) => item.key)

describe.skipIf(!testUri)('personal Inbox on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== testUri || !/^nuphos_test(?:_|$)/u.test(config.mongoDb))
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    config.mexericaGoogleCalendar = {
      ...saved.calendar,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    process.env.MEXERICA_PERSONAL_INBOX = 'everyone'
    await ready()
  })
  afterAll(async () => {
    for (const off of unregister) off()
    config.mexericaGoogleCalendar = saved.calendar
    config.agent.publicBackendUrl = saved.url
    if (saved.inbox === undefined) delete process.env.MEXERICA_PERSONAL_INBOX
    else process.env.MEXERICA_PERSONAL_INBOX = saved.inbox
    await closeDb()
  })
  beforeEach(async () => {
    for (const each of [inboxAccounts(), inboxPending(), inboxMarks()])
      await each.deleteMany({} as never)
    for (const off of unregister) off()
    asana = fakeProvider('asana')
    slack = fakeProvider('slack')
    unregister = [registerInboxProvider(asana.provider), registerInboxProvider(slack.provider)]
    await seedTeam(teamA, [ana, bia])
    await seedTeam(teamB, [ana])
    asana.account('ana', [fakeItem('t1')])
    asana.account('bia', [fakeItem('t2')])
  })

  test('two people and two teams never see or touch each other', async () => {
    const anaA = await connect(who(ana), 'ana')
    const biaA = await connect(who(bia), 'bia')

    expect(await keys(who(ana))).toEqual([`${anaA}:t1`])
    expect(await keys(who(bia))).toEqual([`${biaA}:t2`])
    expect((await inboxOf(who(ana, teamB))).accounts).toEqual([])
    for (const stranger of [who(bia), who(ana, teamB), { ...who(ana), membership: 1 }]) {
      const mark = { accountId: anaA, key: `${anaA}:t1`, version: 1, action: 'dismiss' as const }

      await expect(setMark(stranger, mark)).rejects.toMatchObject({ status: 404 })
      await expect(contextOf(stranger, anaA, `${anaA}:t1`)).rejects.toMatchObject({ status: 404 })
      await expect(disconnect(stranger, anaA)).rejects.toMatchObject({ status: 404 })
    }
    await expect(contextOf(who(ana), anaA, `${biaA}:t2`)).rejects.toMatchObject({ status: 404 })
    expect(await keys(who(ana))).toEqual([`${anaA}:t1`])
  })

  test('the state is used once', async () => {
    const started = await startSignIn({ teamId: teamA, userId: ana, source: 'asana', initiator })
    const state = new URL(started.authorizeUrl).searchParams.get('state')!
    const first = await finishCallback({ state, code: 'ana' })

    expect(first).toHaveProperty('code')
    expect(await finishCallback({ state, code: 'ana' })).toEqual({
      error: 'personal_inbox_not_found',
    })
    const input = {
      teamId: teamA,
      userId: ana,
      initiator,
      ...(first as { state: string; code: string }),
    }

    await completeSignIn(input)
    await expect(completeSignIn(input)).rejects.toMatchObject({ status: 404 })
  })

  test('another app instance, person or team cannot finish a sign-in', async () => {
    const input = await approved(who(ana), 'ana')

    for (const wrong of [
      { ...input, initiator: 'x'.repeat(43) },
      { ...input, userId: bia },
      { ...input, teamId: teamB },
      { ...input, code: 'guess' },
    ]) {
      await expect(completeSignIn(wrong)).rejects.toMatchObject({ status: 404 })
    }
    expect(await inboxAccounts().countDocuments()).toBe(0)
    await completeSignIn(input)
  })

  test('signing in again keeps one account; another external user is a second one', async () => {
    const first = await connect(who(ana), 'ana')

    expect(await connect(who(ana), 'ana')).toBe(first)
    asana.account('ana-work', [fakeItem('t9')])
    await connect(who(ana), 'ana-work')
    expect((await inboxOf(who(ana))).accounts).toHaveLength(2)
  })

  test('an account replaced while it was read is left out of that answer', async () => {
    const source = asana.account('ana', [fakeItem('t1')])

    await connect(who(ana), 'ana')
    source.during = async () => {
      source.during = undefined
      await connect(who(ana), 'ana')
    }
    const during = await inboxOf(who(ana))

    expect(during.items).toEqual([])
    expect(during.accounts[0]).toMatchObject({ coverage: 'unavailable', reason: 'changed' })
    expect((await inboxOf(who(ana))).items).toHaveLength(1)
  })

  test('an account disconnected while it was read does not appear', async () => {
    const source = asana.account('ana', [fakeItem('t1')])
    const id = await connect(who(ana), 'ana')

    source.during = async () => {
      await disconnect(who(ana), id)
    }
    expect(await inboxOf(who(ana))).toMatchObject({ accounts: [], items: [] })
  })

  test('one source failing leaves the other, and partial stays partial', async () => {
    slack.account('ana-slack').failWith = new InboxError('rate_limited', Date.UTC(2027, 0, 1))
    asana.account('ana', [fakeItem('t1')]).coverage = 'partial'
    await connect(who(ana), 'ana')
    await connect(who(ana), 'ana-slack', 'slack')
    const inbox = await inboxOf(who(ana))

    expect(inbox.items.map((item) => item.source)).toEqual(['asana'])
    expect(inbox.accounts).toMatchObject([
      { source: 'asana', coverage: 'partial' },
      {
        source: 'slack',
        coverage: 'unavailable',
        reason: 'rate_limited',
        retryAt: '2027-01-01T00:00:00.000Z',
      },
    ])
  })

  test('a refused token is renewed once; refused again asks to reconnect', async () => {
    const source = asana.account('ana', [fakeItem('t1')])

    await connect(who(ana), 'ana')
    asana.refuseTokens()
    expect((await inboxOf(who(ana))).items).toHaveLength(1)
    source.failWith = new InboxError('auth')
    expect((await inboxOf(who(ana))).accounts[0]).toMatchObject({
      status: 'reconnect',
      coverage: 'unavailable',
    })
    expect((await inboxAccounts().findOne())!.grant).toBeUndefined()
  })

  test('a mark holds up to its version and new activity brings the row back', async () => {
    const source = asana.account('ana', [fakeItem('t1', 3)])
    const accountId = await connect(who(ana), 'ana')
    const key = `${accountId}:t1`
    const mark = (action: 'read' | 'dismiss' | 'snooze' | 'restore', version = 3, until?: string) =>
      setMark(who(ana), { accountId, key, version, action, until })

    await mark('read')
    expect((await inboxOf(who(ana))).items[0]).toMatchObject({ read: true })
    await mark('dismiss')
    expect((await inboxOf(who(ana))).items).toEqual([])
    source.items = [fakeItem('t1', 4)]
    expect((await inboxOf(who(ana))).items[0]).toMatchObject({ read: false, version: 4 })
    await mark('snooze', 4, '2999-01-01T00:00:00.000Z')
    // The mark sent last replaces the one there, and holds only up to its own version.
    await mark('dismiss', 3)
    expect((await inboxOf(who(ana))).items[0]).toMatchObject({ read: false, version: 4 })
    expect((await inboxOf(who(ana))).items[0]).not.toHaveProperty('snoozedUntil')
    await mark('snooze', 4, '2999-01-01T00:00:00.000Z')
    await mark('restore', 4)
    expect((await inboxOf(who(ana))).items[0]).not.toHaveProperty('snoozedUntil')
    await expect(mark('snooze', 4, '2000-01-01T00:00:00.000Z')).rejects.toMatchObject({
      status: 400,
    })
  })

  test('disconnect removes the account and its marks and revokes it at the source', async () => {
    const accountId = await connect(who(ana), 'ana')

    await setMark(who(ana), { accountId, key: `${accountId}:t1`, version: 1, action: 'read' })
    expect(await disconnect(who(ana), accountId)).toEqual({ revoked: true })
    expect(await inboxMarks().countDocuments()).toBe(0)
    expect(asana.revoked).toHaveLength(1)
    expect(asana.forgotten).toEqual([accountId])
  })

  test('the same outside account in two teams is revoked only with the last one', async () => {
    const first = await connect(who(ana), 'ana')
    const second = await connect(who(ana, teamB), 'ana')

    expect(await disconnect(who(ana), first)).toEqual({ revoked: true })
    expect(asana.revoked).toHaveLength(0)
    expect((await inboxOf(who(ana, teamB))).items).toHaveLength(1)
    await disconnect(who(ana, teamB), second)
    expect(asana.revoked).toHaveLength(1)
  })

  test('leaving one team or a refused sign-in does not revoke the other team', async () => {
    await connect(who(ana), 'ana')
    await connect(who(ana, teamB), 'ana')
    await removePersonalInboxOnDeparture(teamB, ana)
    expect(asana.revoked).toHaveLength(0)
    const input = await approved(who(ana, teamB), 'ana')

    await seedTeam(teamB, [ana], [ana])
    await expect(completeSignIn(input)).rejects.toMatchObject({ status: 403 })
    expect(asana.revoked).toHaveLength(0)
    expect((await inboxOf(who(ana))).items).toHaveLength(1)
    await removePersonalInboxOnDeparture(teamA, ana)
    expect(asana.revoked).toHaveLength(1)
  })

  test('leaving the team erases everything there and nothing elsewhere', async () => {
    const accountId = await connect(who(ana), 'ana')

    await setMark(who(ana), { accountId, key: `${accountId}:t1`, version: 1, action: 'read' })
    await startSignIn({ teamId: teamA, userId: ana, source: 'slack', initiator })
    await connect(who(ana, teamB), 'ana')
    await connect(who(bia), 'bia')
    await removePersonalInboxOnDeparture(teamA, ana)
    expect(await inboxAccounts().countDocuments({ teamId: teamA, userId: ana })).toBe(0)
    expect(await inboxPending().countDocuments({ userId: ana })).toBe(0)
    expect(await inboxMarks().countDocuments()).toBe(0)
    expect(await inboxAccounts().countDocuments()).toBe(2)
  })

  test('the sweep catches a departure that was missed', async () => {
    await connect(who(ana), 'ana')
    await connect(who(bia), 'bia')
    await seedTeam(teamA, [ana, bia], [ana])
    expect(await reconcileInboxDepartures()).toBe(1)
    expect(await inboxAccounts().distinct('userId')).toEqual([bia])
  })

  test('deleting an account or a team removes every collection of it', async () => {
    const accountId = await connect(who(ana), 'ana')

    await setMark(who(ana), { accountId, key: `${accountId}:t1`, version: 1, action: 'read' })
    await connect(who(ana, teamB), 'ana')
    await PERSONAL_INBOX_TEAM_DATA[0]!.eraseTeam!(teamA)
    expect(await inboxAccounts().distinct('teamId')).toEqual([teamB])
    await PERSONAL_INBOX_TEAM_DATA[0]!.eraseAccount!(ana)
    expect(await inboxAccounts().countDocuments()).toBe(0)
  })

  test('only the person in the app reaches the routes', async () => {
    const app = (vars: Record<string, unknown>) => {
      const host = new Hono()

      host.use('*', async (c, next) => {
        for (const [key, value] of Object.entries({ teamId: teamA, userId: ana, ...vars }))
          c.set(key as never, value as never)
        await next()
      })
      host.route('/personal-inbox', createPersonalInboxRoutes().team)
      host.onError(errorHandler)

      return host
    }

    for (const agent of [
      {},
      { sessionId: 's', agentRun: true },
      { sessionId: 's', cliToken: true },
    ]) {
      expect((await app(agent).request('/personal-inbox')).status).toBe(403)
    }
    const person = app({ sessionId: 's' })
    const listed = await person.request('/personal-inbox')

    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({ version: 1, accounts: [], items: [] })
  })

  test('with no source registered nothing is offered or read', async () => {
    await connect(who(ana), 'ana')
    for (const off of unregister) off()
    expect(await inboxOf(who(ana))).toEqual({
      version: 1,
      sources: [
        { source: 'slack', available: false, canReply: false },
        { source: 'asana', available: false, canReply: false },
      ],
      accounts: [],
      items: [],
    })
  })

  test('an approved sign-in never claimed is revoked when the data is erased', async () => {
    await approved(who(ana), 'ana')
    await PERSONAL_INBOX_TEAM_DATA[0]!.eraseAccount!(ana)
    expect(await inboxPending().countDocuments()).toBe(0)
    expect(asana.revoked).toHaveLength(1)
  })

  test('a mark sent after the version went back replaces the newer one', async () => {
    const source = asana.account('ana', [fakeItem('t1', 5)])
    const accountId = await connect(who(ana), 'ana')
    const key = `${accountId}:t1`

    await setMark(who(ana), { accountId, key, version: 5, action: 'read' })
    source.items = [fakeItem('t1', 3)]
    expect((await inboxOf(who(ana))).items[0]).toMatchObject({ version: 3, read: true })

    await setMark(who(ana), { accountId, key, version: 3, action: 'dismiss' })
    expect((await inboxOf(who(ana))).items).toEqual([])
  })
  test('an approved sign-in never claimed is revoked when the person leaves', async () => {
    await approved(who(ana), 'ana')
    await removePersonalInboxOnDeparture(teamA, ana)
    expect(asana.revoked).toHaveLength(1)
  })
  test('an approved sign-in never claimed is revoked when a new one starts', async () => {
    await approved(who(ana), 'ana')
    await startSignIn({ teamId: teamA, userId: ana, source: 'asana', initiator })
    expect(asana.revoked).toHaveLength(1)
  })
  test('a state and a code used in parallel succeed once', async () => {
    const s = await startSignIn({ teamId: teamA, userId: ana, source: 'asana', initiator })
    const state = new URL(s.authorizeUrl).searchParams.get('state')!
    const r = await Promise.all(
      Array.from({ length: 8 }, () => finishCallback({ state, code: 'ana' })),
    )
    const ok = r.filter((x) => 'code' in x) as { state: string; code: string }[]

    expect(ok).toHaveLength(1)
    const c = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        completeSignIn({ teamId: teamA, userId: ana, initiator, ...ok[0]! }),
      ),
    )

    expect(c.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  })
  for (const what of ['disconnect', 'reconnect'] as const)
    test(`a ${what} during a renewal is not undone by it`, async () => {
      const id = await connect(who(ana), 'ana')
      const real = asana.provider.refresh!.bind(asana.provider)

      asana.provider.refresh = async (g, d) => {
        asana.provider.refresh = real
        if (what === 'disconnect') await disconnect(who(ana), id)
        else await connect(who(ana), 'ana')

        return real(g, d)
      }
      asana.refuseTokens()
      const out = await inboxOf(who(ana))
      const row = await inboxAccounts().findOne()

      if (what === 'disconnect') expect([out.accounts, row]).toEqual([[], null])
      else {
        expect(row!.generation).toBe(2)
        expect((await inboxOf(who(ana))).items).toHaveLength(1)
      }
    })
})
