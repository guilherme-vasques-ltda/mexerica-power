import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { disconnect } from '../accounts'
import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { contextOf, inboxOf } from '../list'
import { registerInboxProvider } from '../providers'
import { inboxAccounts, inboxMarks, inboxPending, ready } from '../store'

import { comment, fakeAsana, fakeTask } from './fake-asana.fixture'
import { APP, configure } from './harness.fixture'
import { forgetAll } from './memory'
import { asanaProvider } from './provider'

import type { Owner } from '../store'
import type { InboxFetch } from '../types'

const testUri = process.env.TEST_MONGODB_URI
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const owner: Owner = { teamId, userId, membership: 0 }
const initiator = 'i'.repeat(43)
const saved = {
  inbox: config.mexericaPersonalInbox,
  calendar: config.mexericaGoogleCalendar,
  url: config.agent.publicBackendUrl,
}

let asana: ReturnType<typeof fakeAsana>
let off = () => {}
const deps = () => ({ fetch: asana.fetch })

async function connect() {
  const started = await startSignIn({ teamId, userId, source: 'asana', initiator }, deps())
  const state = new URL(started.authorizeUrl).searchParams.get('state')!
  const back = await finishCallback({ state, code: 'código' }, deps())

  if ('error' in back) throw new Error(back.error)

  return (await completeSignIn({ teamId, userId, initiator, ...back }, deps())).accountId
}

describe.skipIf(!testUri)('personal Inbox with Asana on MongoDB', () => {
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
    configure(APP)
    off = registerInboxProvider(asanaProvider)
    await ready()
  })
  afterAll(async () => {
    off()
    config.mexericaGoogleCalendar = saved.calendar
    config.agent.publicBackendUrl = saved.url
    config.mexericaPersonalInbox = saved.inbox
    await closeDb()
  })
  beforeEach(async () => {
    for (const each of [inboxAccounts(), inboxPending(), inboxMarks()]) await each.deleteMany({})
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe Exemplo',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    forgetAll()
    asana = fakeAsana()
    asana.tasks.set('1', [fakeTask('11', { name: 'Da primeira conta' })])
    asana.stories.set('11', [comment('1001', '2026-12-02T10:00:00.000Z')])
  })

  test('aceite: conta trocada', async () => {
    const first = await connect()

    expect((await inboxOf(owner, deps())).items.map(({ title }) => title)).toEqual([
      'Da primeira conta',
    ])
    await disconnect(owner, first, deps())
    asana.me = { gid: '902', name: 'Carla Exemplo', email: 'carla@example.test' }
    asana.tasks.set('1', [fakeTask('12', { name: 'Da segunda conta' })])
    const second = await connect()
    const inbox = await inboxOf(owner, deps())

    expect(second).not.toBe(first)
    expect(inbox.accounts.map(({ name }) => name)).toEqual(['carla@example.test'])
    expect(inbox.items.map(({ key, title }) => [key, title])).toEqual([
      [`${second}:1:12`, 'Da segunda conta'],
    ])
    await expect(contextOf(owner, first, `${first}:1:11`, deps())).rejects.toMatchObject({
      status: 404,
    })
    expect(asana.paths()).toContain('/-/oauth_revoke')
  })

  test('a token Asana refuses is renewed once, and refused again asks to connect', async () => {
    const accountId = await connect()

    asana.failures.set('/api/1.0/workspaces', { status: 401 })
    const [account] = (await inboxOf(owner, deps())).accounts

    expect(account).toMatchObject({ id: accountId, status: 'reconnect', coverage: 'unavailable' })
    expect(asana.paths().filter((path) => path === '/-/oauth_token')).toHaveLength(2)
    expect((await inboxAccounts().findOne({}))?.grant).toBeUndefined()
  })

  test('what Asana says it granted is what is kept', async () => {
    const fetch: InboxFetch = async (url, init) =>
      url.endsWith('/-/oauth_token')
        ? Response.json({ access_token: 'acesso', expires_in: 3600, scope: 'tasks:read' })
        : asana.fetch(url, init)
    const started = await startSignIn(
      { teamId, userId, source: 'asana', initiator, write: true },
      deps(),
    )
    const state = new URL(started.authorizeUrl).searchParams.get('state')!
    const back = await finishCallback({ state, code: 'código' }, { fetch })

    if ('error' in back) throw new Error(back.error)
    await completeSignIn({ teamId, userId, initiator, ...back }, deps())

    expect((await inboxAccounts().findOne({}))!.scopes).toEqual(['tasks:read'])
  })

  test('nothing read from Asana is stored', async () => {
    const accountId = await connect()
    const key = `${accountId}:1:11`

    await inboxOf(owner, deps())
    await contextOf(owner, accountId, key, deps())
    const stored = await Promise.all(
      [inboxAccounts(), inboxPending(), inboxMarks()].map((each) =>
        each.find({} as never).toArray(),
      ),
    )

    expect(JSON.stringify(stored)).not.toMatch(/Da primeira conta|Comentário|acesso|renovação/u)
  })

  async function signInFails(team: string) {
    asana.failures.set('/api/1.0/workspaces', { status: 500 })
    const started = await startSignIn({ teamId: team, userId, source: 'asana', initiator }, deps())
    const state = new URL(started.authorizeUrl).searchParams.get('state')!

    expect(await finishCallback({ state, code: 'código' }, deps())).toEqual({
      error: 'personal_inbox_failed',
    })
  }

  test('a sign-in that fails after naming the person is revoked', async () => {
    await signInFails(teamId)

    expect(asana.paths()).toContain('/-/oauth_revoke')
  })

  test('it is not revoked while another team uses the same account', async () => {
    await connect()
    const other = new ObjectId()

    await teams().deleteOne({ _id: other })
    await teams().insertOne({
      _id: other,
      name: 'Outra Equipe Exemplo',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await signInFails(other.toHexString())

    expect(asana.paths()).not.toContain('/-/oauth_revoke')
    await teams().deleteOne({ _id: other })
  })

  test('the person still sees the task when its stories are slow', async () => {
    await connect()
    const moved = Array.from({ length: 300 }, (_, at) => ({
      ...comment(String(5000 + at), '2026-12-04T10:00:00.000Z'),
      resource_subtype: 'due_date_changed',
    }))

    asana.stories.set('11', [...moved, comment('1', '2026-12-02T10:00:00.000Z')])
    const start = Date.now()
    let now = start
    const slow = {
      fetch: (url: string, init: RequestInit) => {
        now += 4200
        setSystemTime(new Date(now))

        return asana.fetch(url, init)
      },
    }
    const inbox = await inboxOf(owner, slow).finally(() => {
      setSystemTime()
    })

    expect(inbox.items).toHaveLength(1)
    expect(inbox.accounts[0]).toMatchObject({ coverage: 'partial' })
    expect(now - start).toBeLessThan(20_000)
  })
})
