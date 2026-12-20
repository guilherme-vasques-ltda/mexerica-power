import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { personalCredentials, teamByosBindings } from '@/models'

import { MEXERICA_TEAM_DATA } from '../team-data/registry'

import { connectAccount } from './connect'
import { disconnectAccount, listAccounts } from './connections'
import { setAccountBot, setNewBots } from './grants'
import { fakeLinear } from './linear.fixture'
import { createLinearRoutes } from './routes'
import { linearGrants, linearKeys } from './store'

import type { Owner } from './connections'
import type { LinearWorkspaceBinding } from '@/models'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const adminId = new ObjectId().toHexString()
const BOT = 'linear-bot-1'
const BOT2 = 'linear-bot-2'
const BOT3 = 'linear-bot-3'
const OTHER_BOT = 'linear-bot-4'
const ARCHIVED_BOT = 'linear-bot-5'
const ALL_BOTS = [BOT, BOT2, BOT3, OTHER_BOT, ARCHIVED_BOT]
const saved = { ...config.byos.linear }
const savedSwitch = process.env.MEXERICA_LINEAR
const KEY_A = 'lin_api_SINTETICO_GRANTS_1234567890'

const owner = (overrides: Partial<Owner> = {}): Owner => ({
  teamId,
  userId,
  membership: 0,
  teamRole: 'EDITOR',
  ...overrides,
})

async function seedTeam(entries: { userId: string; role?: string }[]) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Teste',
    avatarUrl: '',
    ownerID: new ObjectId(adminId),
    contactEmails: [],
    members: entries.map((entry, at) => ({
      userId: new ObjectId(entry.userId),
      role: entry.role ?? 'EDITOR',
      joinedAt: new Date(at),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function seedBots() {
  await agentConversations().deleteMany({ sessionId: { $in: ALL_BOTS } })
  await agentConversations().insertMany([
    { sessionId: BOT, userId, teamId, avatar: '05-rembrandt', title: 'Bot' },
    { sessionId: BOT2, userId, teamId, avatar: '05-rembrandt', title: 'Bot 2' },
    { sessionId: OTHER_BOT, userId: otherId, teamId, avatar: '05-rembrandt', title: 'Outro' },
    { sessionId: ARCHIVED_BOT, userId, teamId, avatar: '05-rembrandt', archivedAt: new Date() },
  ] as never)
}

const envelope = (text: string) => ({
  v: 1 as const,
  alg: 'A256GCM' as const,
  keyId: 'default',
  iv: 'iv',
  authTag: 'tag',
  ciphertext: text,
})

function binding(id: ObjectId): LinearWorkspaceBinding {
  return {
    id,
    label: 'Equipe Linear',
    workspaceId: 'ws-team',
    workspaceName: 'Workspace Equipe',
    organizationUrlKey: 'equipe',
    accountId: 'acct',
    accountName: 'Conta Equipe',
    scope: 'read,write',
    encryptedAccessToken: envelope('token'),
    createdAt: new Date('2026-12-01T12:00:00Z'),
    access: {
      memberAllowList: ['*'],
      ownerUserId: adminId,
      updatedAt: new Date(),
      updatedBy: adminId,
    },
  }
}

// Real Mongo, never the default database; Linear is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear Bot grants on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    Object.assign(config.byos.linear, saved)
    if (savedSwitch === undefined) delete process.env.MEXERICA_LINEAR
    else process.env.MEXERICA_LINEAR = savedSwitch
    await closeDb()
  })

  beforeEach(async () => {
    Object.assign(config.byos.linear, saved, {
      encryptionKey: 'b'.repeat(64),
      encryptionKeyId: 'default',
    })
    delete process.env.MEXERICA_LINEAR
    await linearKeys().deleteMany({})
    await linearGrants().deleteMany({})
    await personalCredentials().deleteMany({ userId: { $in: [userId, otherId, adminId] } })
    await teamByosBindings().deleteMany({ _id: new ObjectId(teamId) })
    await seedTeam([
      { userId, role: 'EDITOR' },
      { userId: otherId, role: 'EDITOR' },
      { userId: adminId, role: 'ADMINISTRATOR' },
    ])
    await seedBots()
  })

  test('grants are stored per Bot with revision, default all four and list only own rows', async () => {
    const linear = fakeLinear()
    const view = await connectAccount(owner(), linear.addAccount('ana', { token: KEY_A }).token, {
      fetch: linear.fetch,
    })
    const credited = await setAccountBot(owner(), view.id, BOT, ['edit', 'read', 'read'])

    expect(credited.bots).toEqual([{ botId: BOT, verbs: ['read', 'edit'] }])
    expect(credited.newBots).toEqual(['read', 'create', 'edit', 'comment'])
    let row = await linearGrants().findOne({ botId: BOT })

    expect(row).toMatchObject({
      teamId,
      userId,
      account: view.id,
      botId: BOT,
      verbs: ['read', 'edit'],
      revision: 1,
    })
    await setAccountBot(owner(), view.id, BOT, ['read'])
    row = await linearGrants().findOne({ botId: BOT })
    expect(row).toMatchObject({ verbs: ['read'], revision: 2 })
    expect((await listAccounts(owner())).find((each) => each.id === view.id)!.bots).toEqual([
      { botId: BOT, verbs: ['read'] },
    ])
    await expect(setAccountBot(owner(), view.id, OTHER_BOT, ['read'])).rejects.toMatchObject({
      status: 400,
      code: 'linear_bot_invalid',
    })
    await expect(setAccountBot(owner(), view.id, ARCHIVED_BOT, ['read'])).rejects.toMatchObject({
      status: 400,
      code: 'linear_bot_invalid',
    })
    await expect(setAccountBot(owner(), view.id, 'missing', ['read'])).rejects.toMatchObject({
      status: 400,
      code: 'linear_bot_invalid',
    })
    await expect(setAccountBot(owner(), view.id, '*', ['read'])).rejects.toMatchObject({
      status: 400,
      code: 'linear_bot_invalid',
    })
    for (const verbs of [['delete'], ['read', 'delete'], ['admin'], 'read']) {
      await expect(setAccountBot(owner(), view.id, BOT, verbs)).rejects.toMatchObject({
        status: 400,
        code: 'invalid_request',
      })
    }
    expect(await linearGrants().findOne({ botId: BOT })).toMatchObject({
      verbs: ['read'],
      revision: 2,
    })
    await expect(
      setAccountBot({ ...owner(), userId: otherId }, view.id, OTHER_BOT, ['read']),
    ).rejects.toMatchObject({ code: 'linear_not_found' })
  })

  test('OAuth and workspace accounts take grants from their owners, one person per Bot', async () => {
    const credentialId = new ObjectId()

    await personalCredentials().insertOne({
      _id: credentialId,
      userId,
      provider: 'linear',
      providerUserId: 'user-oauth',
      login: 'Ana OAuth',
      workspaceId: 'ws-oauth',
      workspaceName: 'Org OAuth',
      encryptedAccessToken: envelope('access'),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    const bindingId = new ObjectId()

    await teamByosBindings().insertOne({
      _id: new ObjectId(teamId),
      linearWorkspaces: [binding(bindingId)],
    } as never)
    const oauthView = await setAccountBot(owner(), `oauth:${credentialId.toHexString()}`, BOT, [
      'comment',
    ])

    expect(oauthView).toMatchObject({
      id: `oauth:${credentialId.toHexString()}`,
      source: 'oauth',
      bots: [{ botId: BOT, verbs: ['comment'] }],
    })
    const workspaceAccount = `workspace:${bindingId.toHexString()}`
    const ownerWorkspace = await setAccountBot(owner(), workspaceAccount, BOT, ['read'])
    const otherWorkspace = await setAccountBot(
      { ...owner(), userId: otherId },
      workspaceAccount,
      OTHER_BOT,
      ['create', 'edit'],
    )

    expect(ownerWorkspace.bots).toEqual([{ botId: BOT, verbs: ['read'] }])
    expect(otherWorkspace.bots).toEqual([{ botId: OTHER_BOT, verbs: ['create', 'edit'] }])
    expect(
      (await listAccounts(owner())).find((each) => each.id === workspaceAccount)!.bots,
    ).toEqual([{ botId: BOT, verbs: ['read'] }])
    expect(
      (await listAccounts({ ...owner(), userId: otherId })).find(
        (each) => each.id === workspaceAccount,
      )!.bots,
    ).toEqual([{ botId: OTHER_BOT, verbs: ['create', 'edit'] }])
    await expect(
      setAccountBot(
        { ...owner(), userId: otherId },
        `oauth:${credentialId.toHexString()}`,
        OTHER_BOT,
        ['read'],
      ),
    ).rejects.toMatchObject({ code: 'linear_not_found' })
  })

  test('turning new Bots off first gives live Bots without a row what they had', async () => {
    const linear = fakeLinear()
    const view = await connectAccount(owner(), linear.addAccount('ana', { token: KEY_A }).token, {
      fetch: linear.fetch,
    })

    await setAccountBot(owner(), view.id, BOT, ['read'])
    const off = await setNewBots(owner(), view.id, [])

    expect(off.newBots).toEqual([])
    expect(off.bots).toEqual([
      { botId: BOT, verbs: ['read'] },
      { botId: BOT2, verbs: ['read', 'create', 'edit', 'comment'] },
    ])
    const materialized = await linearGrants().findOne({ botId: BOT2 })

    expect(materialized).toMatchObject({
      verbs: ['read', 'create', 'edit', 'comment'],
      revision: 1,
    })
    expect(await linearGrants().findOne({ botId: '*' })).toMatchObject({
      verbs: [],
      revision: 1,
    })
    expect(await linearGrants().findOne({ botId: BOT })).toMatchObject({
      verbs: ['read'],
      revision: 1,
    })
    await agentConversations().insertOne({
      sessionId: BOT3,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot 3',
    } as never)
    const later = await setNewBots(owner(), view.id, ['read'])

    expect(later.newBots).toEqual(['read'])
    expect(later.bots).toEqual([
      { botId: BOT, verbs: ['read'] },
      { botId: BOT2, verbs: ['read', 'create', 'edit', 'comment'] },
    ])
    await setNewBots(owner(), view.id, ['read', 'create', 'edit', 'comment'])
    expect(await linearGrants().findOne({ botId: BOT2 })).toMatchObject({
      verbs: ['read', 'create', 'edit', 'comment'],
    })
  })

  test('the routes enforce the person, the switch and the encoded account ids', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana', { token: KEY_A })
    const root = new Hono()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      const kind = c.req.header('x-test')

      c.set('userId' as never, c.req.header('x-user') ?? userId)
      c.set('teamId' as never, teamId)
      if (kind !== 'cli') c.set('sessionId' as never, 'app-session')
      if (kind === 'cli') c.set('cliToken' as never, true as never)
      await next()
    })
    root.route('/', createLinearRoutes({ fetch: linear.fetch }).team)
    const send = (
      method: string,
      path: string,
      body?: unknown,
      headers: Record<string, string> = {},
    ) =>
      root.request(path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    const created = (await (await send('POST', '/keys', { key: ana.token })).json()) as {
      id: string
    }
    const encoded = encodeURIComponent(created.id)

    expect(
      (await send('PUT', `/accounts/${encoded}/bots/${BOT}`, { verbs: ['read'] })).status,
    ).toBe(200)
    const refused = await send('PUT', `/accounts/${encoded}/bots/${BOT}`, { verbs: ['delete'] })

    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ error: { code: 'invalid_request' } })
    expect((await send('PUT', `/accounts/${encoded}/new-bots`, { verbs: [] })).status).toBe(200)
    expect(
      (
        await send(
          'PUT',
          `/accounts/${encoded}/bots/${BOT}`,
          { verbs: ['read'] },
          { 'x-test': 'cli' },
        )
      ).status,
    ).toBe(403)
    expect(
      (await send('PUT', `/accounts/${encoded}/bots/${OTHER_BOT}`, { verbs: ['read'] })).status,
    ).toBe(400)
    const unknownWorkspace = encodeURIComponent(`workspace:${new ObjectId().toHexString()}`)

    expect(
      (await send('PUT', `/accounts/${unknownWorkspace}/bots/${BOT}`, { verbs: ['read'] })).status,
    ).toBe(404)
    process.env.MEXERICA_LINEAR = 'off'
    expect(
      (await send('PUT', `/accounts/${encoded}/bots/${BOT}`, { verbs: ['read'] })).status,
    ).toBe(404)
  })

  test('disconnecting clears its grants and the registry erases both collections', async () => {
    const linear = fakeLinear()
    const view = await connectAccount(owner(), linear.addAccount('ana', { token: KEY_A }).token, {
      fetch: linear.fetch,
    })

    await setAccountBot(owner(), view.id, BOT, ['read'])
    await disconnectAccount(owner(), view.id)
    expect(await linearGrants().countDocuments({})).toBe(0)
    const bia = linear.addAccount('bia')

    await connectAccount(owner(), bia.token, { fetch: linear.fetch })
    await setAccountBot(owner(), (await listAccounts(owner()))[0]!.id, BOT, ['read'])
    const entry = MEXERICA_TEAM_DATA.find((each) => each.collection === 'mexerica_linear_grants')

    expect(entry).toMatchObject({
      collection: 'mexerica_linear_grants',
      exported: false,
      why: 'Permissions tied to Linear accounts are erased with them',
    })
    await entry!.eraseTeam!(teamId)
    expect(await linearGrants().countDocuments({})).toBe(0)
    expect(await linearKeys().countDocuments({})).toBe(0)
  })
})
