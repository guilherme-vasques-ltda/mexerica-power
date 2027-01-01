import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { personalCredentials, teamByosBindings } from '@/models'

import { withLinearAccount, usableLinearAccounts } from './access'
import { LinearApiError } from './api'
import { connectAccount } from './connect'
import { setAccountBot, setNewBots } from './grants'
import { fakeLinear } from './linear.fixture'
import { linearGrants, linearKeys } from './store'
import { pickLinearAccount } from './tool-runtime'

import type { LinearAccessDeps } from './access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { LinearWorkspaceBinding } from '@/models'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const adminId = new ObjectId().toHexString()
const BOT = 'linear-access-bot-1'
const OTHER_BOT = 'linear-access-bot-2'
const CHANNEL = 'linear-access-channel-1'
const ALL_SESSIONS = [BOT, OTHER_BOT, CHANNEL]
const KEY_A = 'lin_api_SINTETICO_ACCESS_1234567890'
const OAUTH_TOKEN = 'lin_oauth_SINTETICO_ACCESS_TOKEN'
const WORKSPACE_TOKEN = 'lin_workspace_SINTETICO_ACCESS_TOKEN'
const saved = { ...config.byos.linear }
const savedSwitch = process.env.MEXERICA_LINEAR
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY

const ctx = (overrides: Partial<PreviewToolContext> = {}): PreviewToolContext => ({
  userId,
  teamId,
  sessionId: BOT,
  locale: 'pt-BR',
  turnKey: 'turn-1',
  turnOrigin: 'user',
  ...overrides,
})
const deps: LinearAccessDeps = { directChat: { humanTurn: async () => true } }
const ALL_VERBS = ['read', 'create', 'edit', 'comment'] as const

async function seedTeam() {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Teste',
    avatarUrl: '',
    ownerID: new ObjectId(adminId),
    contactEmails: [],
    members: [userId, otherId, adminId].map((id, at) => ({
      userId: new ObjectId(id),
      role: id === adminId ? 'ADMINISTRATOR' : 'EDITOR',
      joinedAt: new Date(at),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function seedConversations(chat: Record<string, unknown> = {}) {
  await agentConversations().deleteMany({ sessionId: { $in: ALL_SESSIONS } })
  await agentConversations().insertMany([
    {
      sessionId: BOT,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot',
      ...chat,
    },
    { sessionId: OTHER_BOT, userId: otherId, teamId, avatar: '05-rembrandt', title: 'Outro' },
  ] as never)
}

async function connectKey() {
  const linear = fakeLinear()
  const ana = linear.addAccount('ana', { token: KEY_A })
  const view = await connectAccount({ teamId, userId, membership: 0 }, ana.token, {
    fetch: linear.fetch,
  })

  return { linear, view, accountId: view.id }
}

async function seedOAuthCredential() {
  const id = new ObjectId()

  await personalCredentials().insertOne({
    _id: id,
    userId,
    provider: 'linear',
    providerUserId: 'user-oauth',
    login: 'Ana OAuth',
    workspaceId: 'ws-oauth',
    workspaceName: 'Org OAuth',
    encryptedAccessToken: encryptLinearSecret(OAUTH_TOKEN),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)

  return `oauth:${id.toHexString()}`
}

function workspaceBinding(
  id: ObjectId,
  access: LinearWorkspaceBinding['access'],
): LinearWorkspaceBinding {
  return {
    id,
    label: 'Equipe Linear',
    workspaceId: 'ws-team',
    workspaceName: 'Workspace Equipe',
    organizationUrlKey: 'equipe',
    accountId: 'acct',
    accountName: 'Conta Equipe',
    scope: 'read,write',
    encryptedAccessToken: encryptLinearSecret(WORKSPACE_TOKEN),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: new Date('2026-12-01T12:00:00Z'),
    access,
  }
}

async function seedWorkspace(allowList: string[], ownerUserId = userId) {
  const id = new ObjectId()

  await teamByosBindings().insertOne({
    _id: new ObjectId(teamId),
    linearWorkspaces: [
      workspaceBinding(id, {
        memberAllowList: allowList,
        ownerUserId,
        updatedAt: new Date(),
        updatedBy: ownerUserId,
      }),
    ],
  } as never)

  return `workspace:${id.toHexString()}`
}

// Real Mongo, never the default database; Linear is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear access on MongoDB', () => {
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
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    await closeDb()
  })

  beforeEach(async () => {
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    Object.assign(config.byos.linear, saved, {
      encryptionKey: 'b'.repeat(64),
      encryptionKeyId: 'default',
    })
    delete process.env.MEXERICA_LINEAR
    await linearKeys().deleteMany({})
    await linearGrants().deleteMany({})
    await personalCredentials().deleteMany({ userId: { $in: [userId, otherId, adminId] } })
    await teamByosBindings().deleteMany({ _id: new ObjectId(teamId) })
    await seedTeam()
    await seedConversations()
  })

  test('a new account is allowed for all four verbs on own live Bot, and its token stays sealed', async () => {
    const { accountId } = await connectKey()
    const accounts = await usableLinearAccounts(ctx(), 'read', deps)

    expect(accounts).toHaveLength(1)
    expect(accounts[0]).toMatchObject({
      id: accountId,
      source: 'key',
      name: 'Linear',
      linearUser: 'Pessoa ana',
      organization: { name: 'Organizacao Exemplo', urlKey: 'exemplo-ana' },
    })
    expect(JSON.stringify(accounts)).not.toContain(KEY_A)
    for (const verb of ALL_VERBS) {
      expect((await usableLinearAccounts(ctx(), verb, deps)).map((each) => each.id)).toEqual([
        accountId,
      ])
    }
    expect(await withLinearAccount(accounts[0]!, async (token) => token)).toBe(KEY_A)
    await setAccountBot({ teamId, userId, membership: 0 }, accountId, BOT, ['read'])
    expect((await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)).toEqual([
      accountId,
    ])
    expect(await usableLinearAccounts(ctx(), 'create', deps)).toEqual([])
    expect(
      await usableLinearAccounts(ctx({ userId: otherId, sessionId: OTHER_BOT }), 'read', deps),
    ).toEqual([])
  })

  test('the switch, membership, archived Bot and non-direct turns keep personal accounts out', async () => {
    const { accountId } = await connectKey()
    const oauth = await seedOAuthCredential()

    expect(
      (await usableLinearAccounts(ctx(), 'read', deps))
        .map((each) => each.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([accountId, oauth].sort((a, b) => a.localeCompare(b)))
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { archivedAt: new Date() } })
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await agentConversations().updateOne({ sessionId: BOT }, { $unset: { archivedAt: '' } })
    await agentConversations().updateOne(
      { sessionId: BOT },
      { $set: { participantIds: [userId, otherId] } },
    )
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await agentConversations().updateOne({ sessionId: BOT }, { $unset: { participantIds: '' } })
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { group: true } })
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await agentConversations().updateOne({ sessionId: BOT }, { $unset: { group: '' } })
    for (const context of [
      ctx({ turnOrigin: 'trigger' }),
      ctx({ conversationOwnerUserId: otherId }),
      ctx({ turnKey: undefined }),
      ctx({ bergaRole: 'leader' }),
    ]) {
      expect(await usableLinearAccounts(context, 'read', deps)).toEqual([])
    }
    process.env.MEXERICA_LINEAR = 'false'
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    delete process.env.MEXERICA_LINEAR
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { external: 'slack' } })
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
  })

  test('the conversation credential selection decides which accounts are reachable', async () => {
    const { accountId } = await connectKey()
    const oauth = await seedOAuthCredential()
    const workspace = await seedWorkspace(['*'])
    const bindingId = workspace.slice('workspace:'.length)
    const select = (credentialAccess: Record<string, unknown>) =>
      agentConversations().updateOne(
        { sessionId: BOT },
        { $set: { credentialAccess: credentialAccess as never } },
      )

    await select({ personalCredentialIds: ['github'], linearWorkspaceIds: [] })
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await select({ personalCredentialIds: ['linear'], linearWorkspaceIds: [] })
    expect(
      (await usableLinearAccounts(ctx(), 'read', deps))
        .map((each) => each.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([accountId, oauth].sort((a, b) => a.localeCompare(b)))
    await select({ personalCredentialIds: ['linear'], linearWorkspaceIds: [bindingId] })
    expect(
      (await usableLinearAccounts(ctx(), 'read', deps))
        .map((each) => each.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([accountId, oauth, workspace].sort((a, b) => a.localeCompare(b)))
    await select({
      teamIdentity: ['linear'],
      personalCredentialIds: ['linear'],
      linearWorkspaceIds: [bindingId],
    })
    expect((await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)).toEqual([
      workspace,
    ])
    await agentConversations().updateOne({ sessionId: BOT }, { $unset: { credentialAccess: '' } })
    expect(
      (await usableLinearAccounts(ctx(), 'read', deps))
        .map((each) => each.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([accountId, oauth].sort((a, b) => a.localeCompare(b)))
    await select({ allCredentials: true })
    expect(
      (await usableLinearAccounts(ctx(), 'read', deps))
        .map((each) => each.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([accountId, oauth, workspace].sort((a, b) => a.localeCompare(b)))
  })

  test('"All" includes a Linear connected with a key alone, as far as the Bot is allowed', async () => {
    const { accountId } = await connectKey()
    const select = (credentialAccess: Record<string, unknown>) =>
      agentConversations().updateOne(
        { sessionId: BOT },
        { $set: { credentialAccess: credentialAccess as never } },
      )
    const usable = async () =>
      (await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)

    await select({ allCredentials: true, personalCredentialIds: [] })
    expect(await usable()).toEqual([accountId])
    await select({ allCredentials: true, teamIdentity: ['linear'] })
    expect(await usable()).toEqual([])
    await select({ personalCredentialIds: [] })
    expect(await usable()).toEqual([])
    await select({ allCredentials: true })
    await setAccountBot({ teamId, userId, membership: 0 }, accountId, BOT, [])
    expect(await usable()).toEqual([])
  })

  test('a team workspace is used only when every reader of the conversation has access', async () => {
    const workspace = await seedWorkspace([userId])
    const bindingId = workspace.slice('workspace:'.length)
    const select = { personalCredentialIds: [], linearWorkspaceIds: [bindingId] } as never

    await agentConversations().updateOne(
      { sessionId: BOT },
      { $set: { credentialAccess: select, participantIds: [userId, otherId] } },
    )
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { participantIds: [userId] } })
    expect((await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)).toEqual([
      workspace,
    ])
    await teamByosBindings().updateOne(
      { _id: new ObjectId(teamId) },
      { $set: { 'linearWorkspaces.0.access.memberAllowList': ['*'] } },
    )
    await agentConversations().updateOne(
      { sessionId: BOT },
      { $set: { participantIds: [userId, otherId] } },
    )
    expect((await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)).toEqual([
      workspace,
    ])
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { external: 'slack' } })
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await agentConversations().deleteOne({ sessionId: BOT })
    await agentConversations().insertOne({
      sessionId: CHANNEL,
      userId,
      teamId,
      kind: 'channel',
      agentSessionIds: [BOT],
      generalAccess: 'reply',
      credentialAccess: select,
    } as never)
    await agentConversations().insertOne({
      sessionId: BOT,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot',
    } as never)
    expect(
      (await usableLinearAccounts(ctx({ sessionId: CHANNEL }), 'read', deps)).map(
        (each) => each.id,
      ),
    ).toEqual([workspace])
    await teamByosBindings().updateOne(
      { _id: new ObjectId(teamId) },
      { $set: { 'linearWorkspaces.0.access.memberAllowList': [userId] } },
    )
    expect(await usableLinearAccounts(ctx({ sessionId: CHANNEL }), 'read', deps)).toEqual([])
  })

  test('withLinearAccount opens the key only for the call and marks reconnect on 401 and 429', async () => {
    const { accountId } = await connectKey()
    const [account] = await usableLinearAccounts(ctx(), 'read', deps)

    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(401))),
    ).rejects.toMatchObject({ status: 409, code: 'linear_reconnect' })
    expect((await linearKeys().findOne({}))!.status).toBe('reconnect')
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
    await linearKeys().updateOne({}, { $set: { status: 'active' } })
    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(429, 30))),
    ).rejects.toMatchObject({
      status: 429,
      code: 'linear_rate_limited',
      details: { retryAfter: 30 },
    })
    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(500))),
    ).rejects.toMatchObject({
      status: 502,
      code: 'linear_failed',
      message: 'Linear did not answer',
      details: { uncertain: true },
    })
    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(400, null, false, true))),
    ).rejects.toMatchObject({
      status: 409,
      code: 'linear_conflict',
      message: 'Linear already has an item like this',
    })
    expect(accountId).toBe(account!.id)
  })

  test('OAuth grants open their stored token and a 401 flags them for reconnecting', async () => {
    const oauth = await seedOAuthCredential()
    const [account] = await usableLinearAccounts(ctx(), 'read', deps)

    expect(account!.id).toBe(oauth)
    expect(JSON.stringify(account)).not.toContain(OAUTH_TOKEN)
    expect(await withLinearAccount(account!, async (token) => token)).toBe(OAUTH_TOKEN)
    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(401))),
    ).rejects.toMatchObject({ status: 409, code: 'linear_reconnect' })
    const row = await personalCredentials().findOne({ provider: 'linear' })

    expect(row?.reconnectRequiredAt).toBeInstanceOf(Date)
    expect(await usableLinearAccounts(ctx(), 'read', deps)).toEqual([])
  })

  test('while the own account waits to be reconnected, the team one is used only when named', async () => {
    const workspace = await seedWorkspace(['*'])
    const pick = (accountId?: string) =>
      pickLinearAccount(ctx(), 'read', accountId, { access: deps }).then(({ id }) => id)

    await agentConversations().updateOne(
      { sessionId: BOT },
      {
        $set: {
          credentialAccess: {
            linearWorkspaceIds: [workspace.slice('workspace:'.length)],
          } as never,
        },
      },
    )
    expect(await pick()).toBe(workspace)

    const refused = {
      status: 403,
      code: 'linear_not_allowed',
      message: expect.stringContaining('needs to be reconnected'),
    }

    await seedOAuthCredential()
    await personalCredentials().updateOne({ userId }, { $set: { reconnectRequiredAt: new Date() } })
    await expect(pick()).rejects.toMatchObject(refused)
    expect(await pick(workspace)).toBe(workspace)

    await personalCredentials().deleteMany({ userId })
    const { accountId } = await connectKey()

    await linearKeys().updateOne({}, { $set: { status: 'reconnect' } })
    await expect(pick()).rejects.toMatchObject(refused)
    await setAccountBot({ teamId, userId, membership: 0 }, accountId, BOT, [])
    expect(await pick()).toBe(workspace)
  })

  test('a workspace token comes from the origin cache and 401 invalidates it', async () => {
    const workspace = await seedWorkspace(['*'])
    const bindingId = workspace.slice('workspace:'.length)

    await agentConversations().updateOne(
      { sessionId: BOT },
      {
        $set: {
          credentialAccess: { personalCredentialIds: [], linearWorkspaceIds: [bindingId] } as never,
        },
      },
    )
    const [account] = await usableLinearAccounts(ctx(), 'read', deps)

    expect(account!.id).toBe(workspace)
    expect(JSON.stringify(account)).not.toContain(WORKSPACE_TOKEN)
    expect(await withLinearAccount(account!, async (token) => token)).toBe(WORKSPACE_TOKEN)
    await expect(
      withLinearAccount(account!, () => Promise.reject(new LinearApiError(401))),
    ).rejects.toMatchObject({ status: 409, code: 'linear_reconnect' })
    await setNewBots({ teamId, userId, membership: 0 }, workspace, ['read'])
    expect((await usableLinearAccounts(ctx(), 'read', deps)).map((each) => each.id)).toEqual([
      workspace,
    ])
  })

  test('turning new Bots off keeps what live Bots had and gives later Bots none', async () => {
    const { accountId } = await connectKey()

    await setNewBots({ teamId, userId, membership: 0 }, accountId, [])
    await agentConversations().insertOne({
      sessionId: 'linear-access-bot-3',
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot 3',
    } as never)
    try {
      for (const verb of ALL_VERBS) {
        expect((await usableLinearAccounts(ctx(), verb, deps)).map((each) => each.id)).toEqual([
          accountId,
        ])
      }
      expect(
        await usableLinearAccounts(ctx({ sessionId: 'linear-access-bot-3' }), 'read', deps),
      ).toEqual([])
    } finally {
      await agentConversations().deleteOne({ sessionId: 'linear-access-bot-3' })
    }
  })
})
