import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { personalCredentials } from '@/models'

import { catalogGmailAccess } from './gmail-catalog'
import { ownerAccess } from './personal-owner-access'
import { COLLECTION, pluginStore } from './plugins/platform/store'

import type { InstanceKey } from './plugins/platform/store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const ID = 'mexerica.gmail'
const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const OLD = new ObjectId().toHexString()
const NEW = new ObjectId().toHexString()
const DENIED = new ObjectId().toHexString()
const owner = `owner-${TEAM}`

type Fixture = { grant?: { ids: string[]; activeId: string | null; revision: number } }
let fixture: Fixture = {}
let teamOf = TEAM

useAgentDb({
  getConversationBySessionId: async (sid: string) => ({
    sessionId: sid,
    userId: owner,
    teamId: teamOf,
    mexericaGmailGrant: fixture.grant,
    createdAt: new Date('2026-01-01'),
  }),
  credentialSourceOf: async (sid: string) => ({
    sessionId: sid,
    userId: owner,
    teamId: teamOf,
    mexericaGmailGrant: fixture.grant,
    createdAt: new Date('2026-01-01'),
  }),
})
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})

const claims = (teamId = TEAM) => ({
  sub: owner,
  own: owner,
  sid: 'conv-1',
  tid: teamId,
  hum: true,
})
const agent = { sessionId: 'conv-1', userId: owner } as never
const key = (subjectKind: InstanceKey['subjectKind'], subjectId: string, teamId = TEAM) => ({
  teamId,
  pluginId: ID,
  instanceId: 'default',
  subjectKind,
  subjectId,
})
const switchOff = (kind: InstanceKey['subjectKind'], id: string, teamId = TEAM) =>
  pluginStore.create({
    ...key(kind, id, teamId),
    ...(kind === 'user' || kind === 'bot' ? { ownerUserId: owner } : {}),
    declaration: { version: '1.0.0', fingerprint: 'x' },
  })
const reason = async (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )

const credential = (id: string, name: string) => ({
  _id: new ObjectId(id),
  provider: 'gmail',
  userId: owner,
  teamId: TEAM,
  login: `${name}@example.test`,
  mexericaGmailName: name,
  createdAt: new Date(),
})

describe.skipIf(!mongoEnabled)('Gmail switched off by the plugin platform, in MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await personalCredentials().insertMany([
      credential(OLD, 'Old'),
      credential(NEW, 'New'),
    ] as never)
    await db()
      .collection<{ _id: string }>('mexerica_gmail_account_owners')
      .insertOne({
        _id: owner,
        revision: 1,
        legacy: [{ teamId: TEAM, accountId: OLD, frozenAt: new Date('2025-01-01') }],
      } as never)
  })

  beforeEach(async () => {
    process.env.MEXERICA_PLUGIN_PLATFORM = 'true'
    fixture = {}
    teamOf = TEAM
    await db()
      .collection(COLLECTION)
      .deleteMany({ teamId: { $in: [TEAM, OTHER_TEAM] } })
  })

  afterAll(async () => {
    delete process.env.MEXERICA_PLUGIN_PLATFORM
    await personalCredentials().deleteMany({ userId: owner })
    await db()
      .collection('mexerica_gmail_account_owners')
      .deleteOne({ _id: owner as never })
    await db()
      .collection(COLLECTION)
      .deleteMany({ teamId: { $in: [TEAM, OTHER_TEAM] } })
    await closeDb()
  })

  describe('without a record, the Gmail policy decides alone', () => {
    test('an old account (legacy id) and a new one (grant) keep working; a denied one stays denied', async () => {
      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(OLD)
      expect(await catalogEntries()).toBe(OLD)
      fixture = { grant: { ids: [NEW], activeId: NEW, revision: 1 } }
      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(NEW)
      expect(await catalogEntries()).toBe(NEW)
      expect(await reason(ownerAccess(claims(), 'gmail', DENIED))).toBe(
        'personal_credential_not_selected',
      )
    })
  })

  describe.each([
    ['an old account', undefined, OLD],
    ['a new account', { ids: [NEW], activeId: NEW, revision: 1 }, NEW],
  ] as [string, Fixture['grant'], string][])('%s', (_, grant, account) => {
    beforeEach(() => {
      fixture = { grant }
    })

    test.each([['team'], ['user'], ['bot'], ['channel']] as const)(
      'a switched-off %s stops every call, proposal and send path',
      async (kind) => {
        await switchOff(kind, { team: TEAM, user: owner, bot: 'conv-1', channel: account }[kind])

        expect(await reason(ownerAccess(claims(), 'gmail'))).toBe('plugin_suspended')
        expect(await catalogEntries()).toBe('none')
      },
    )

    test('a send-only denial stops sends and the non-read-only tools but not reads', async () => {
      const created = await pluginStore.create({
        ...key('user', owner),
        ownerUserId: owner,
        denied: ['send:Gmail message'],
        declaration: { version: '1.0.0', fingerprint: 'x' },
      })

      await pluginStore.update(key('user', owner), created.revision, {
        desired: 'active',
        effective: 'active',
      })

      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(account)
      expect(await reason(ownerAccess(claims(), 'gmail', undefined, ['send']))).toBe(
        'plugin_suspended',
      )
      expect(await reason(ownerAccess(claims(), 'gmail', undefined, ['read', 'send']))).toBe(
        'plugin_suspended',
      )
    })

    test('another account or team still works', async () => {
      await switchOff('channel', DENIED)
      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(account)
      await switchOff('team', OTHER_TEAM, OTHER_TEAM)
      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(account)
    })

    test('a record that cannot be read denies', async () => {
      await db()
        .collection(COLLECTION)
        .insertOne({ ...key('team', TEAM), junk: true })
      expect(await reason(ownerAccess(claims(), 'gmail'))).toBe('plugin_suspended')
    })

    test('with the platform off the same record is not even read', async () => {
      await switchOff('team', TEAM)
      process.env.MEXERICA_PLUGIN_PLATFORM = 'false'
      expect((await ownerAccess(claims(), 'gmail')).connectionId).toBe(account)
    })
  })

  async function catalogEntries() {
    const access = await catalogGmailAccess(agent, TEAM)

    return access?.account ? access.account.id : 'none'
  }
})
