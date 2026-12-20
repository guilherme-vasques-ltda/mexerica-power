import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { revokeDepartedMember } from '@/lib/byos/departing-member'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import * as observability from '@/lib/observability'
import { personalCredentials, teamByosBindings } from '@/models'

import { MEXERICA_TEAM_DATA } from '../team-data/registry'

import { connectAccount } from './connect'
import { disconnectAccount, listAccounts, renameAccount } from './connections'
import { fakeLinear } from './linear.fixture'
import { createLinearRoutes } from './routes'
import { linearStatus } from './status'
import { linearGrants, linearKeys } from './store'

import type { Owner } from './connections'
import type { LinearWorkspaceBinding } from '@/models'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const adminId = new ObjectId().toHexString()
const saved = { ...config.byos.linear }
const savedSwitch = process.env.MEXERICA_LINEAR

const KEY_A = 'lin_api_SINTETICO_ALFA_1234567890'
const KEY_B = 'lin_api_SINTETICO_BETA_1234567890'
const KEY_C = 'lin_api_SINTETICO_GAMA_1234567890'

const owner = (overrides: Partial<Owner> = {}): Owner => ({
  teamId,
  userId,
  membership: 0,
  teamRole: 'EDITOR',
  ...overrides,
})
const deps = (linear: ReturnType<typeof fakeLinear>) => ({ fetch: linear.fetch })

async function seedTeam(entries: { userId: string; role?: string; ended?: boolean }[]) {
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
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

const envelope = (text: string) => ({
  v: 1 as const,
  alg: 'A256GCM' as const,
  keyId: 'default',
  iv: 'iv',
  authTag: 'tag',
  ciphertext: text,
})

function workspaceBinding(
  id: ObjectId,
  label: string,
  access: LinearWorkspaceBinding['access'],
): LinearWorkspaceBinding {
  return {
    id,
    label,
    workspaceId: `ws-${label}`,
    workspaceName: `Workspace ${label}`,
    organizationUrlKey: label.toLowerCase(),
    accountId: 'acct',
    accountName: 'Pessoa Linear',
    scope: 'read,write',
    encryptedAccessToken: envelope('token'),
    createdAt: new Date('2026-12-01T12:00:00Z'),
    access,
  }
}

// Real Mongo, never the default database; Linear is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear keys on MongoDB', () => {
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
    ])
  })

  test('a new key is confirmed, sealed, listed and never sent back; pasting again replaces it', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana', { token: KEY_A })
    const log = spyOn(observability, 'logEvent').mockImplementation(() => {})

    try {
      const view = await connectAccount(owner(), ana.token, deps(linear))

      expect(view.id).toMatch(/^key:[a-f0-9]{24}$/u)
      expect(view).toMatchObject({
        source: 'key',
        name: 'Linear',
        linearUser: 'Pessoa ana',
        organization: { name: 'Organizacao Exemplo', urlKey: 'exemplo-ana' },
        tokenTail: KEY_A.slice(-4),
        status: 'active',
        canManage: true,
        bots: [],
        newBots: ['read', 'create', 'edit', 'comment'],
      })
      expect(JSON.stringify(view)).not.toContain(KEY_A)
      expect(JSON.stringify(log.mock.calls)).not.toContain(KEY_A)
      const row = await linearKeys().findOne({})

      expect(row).not.toBeNull()
      expect(row!.token).toMatchObject({ v: 1, alg: 'A256GCM', keyId: 'default' })
      expect(JSON.stringify(row)).not.toContain(KEY_A)
      const again = await connectAccount(owner(), ` ${KEY_A} `, deps(linear))

      expect(again.id).toBe(view.id)
      expect(await linearKeys().countDocuments({})).toBe(1)
      expect(JSON.stringify(again)).not.toContain(KEY_A)
    } finally {
      log.mockRestore()
    }
  })

  test('a wrong or revoked key is refused and never appears in the error', async () => {
    const linear = fakeLinear()
    const revoked = linear.addAccount('revoked', {
      token: KEY_B,
      rejectStatus: 401,
    })

    for (const [input, options] of [
      ['short', {}],
      ['pat_wrong_prefix_1234567890123456', {}],
      [KEY_C, {}],
      [revoked.token, {}],
    ] as const) {
      try {
        await connectAccount(owner(), input, deps(linear))
        throw new Error('expected a refusal')
      } catch (error) {
        expect(error).toMatchObject({ status: 400, code: 'linear_key_invalid' })
        expect((error as Error).message).not.toContain(input)
        expect(JSON.stringify(options)).not.toContain(input)
      }
    }
    const slow = linear.addAccount('slow', { rejectStatus: 429, retryAfter: '45' })

    await expect(connectAccount(owner(), slow.token, deps(linear))).rejects.toMatchObject({
      status: 429,
      code: 'linear_rate_limited',
      details: { retryAfter: 45 },
    })
    const broken = linear.addAccount('broken', { rejectStatus: 500 })

    await expect(connectAccount(owner(), broken.token, deps(linear))).rejects.toMatchObject({
      status: 502,
      code: 'linear_failed',
    })
  })

  test('without the cipher key connecting is unavailable (503) and keys capability is off', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana', { token: KEY_A })

    config.byos.linear.encryptionKey = undefined
    await expect(connectAccount(owner(), ana.token, deps(linear))).rejects.toMatchObject({
      status: 503,
      code: 'linear_unavailable',
    })
    const status = await linearStatus(owner())

    expect(status.enabled).toBe(true)
    expect(status.capabilities).toMatchObject({ accounts: true, keys: false })
  })

  test('names number themselves, rename only touches the own account, at most 10 keys', async () => {
    const linear = fakeLinear()
    const first = await connectAccount(owner(), linear.addAccount('a').token, deps(linear))

    expect(first.name).toBe('Linear')
    const second = await connectAccount(owner(), linear.addAccount('b').token, deps(linear))

    expect(second.name).toBe('Linear 2')
    expect((await renameAccount(owner(), second.id, 'linear')).name).toBe('linear 2')
    expect((await renameAccount(owner(), encodeURIComponent(second.id), 'Vendas')).name).toBe(
      'Vendas',
    )
    expect((await renameAccount(owner(), second.id, null)).name).toBe('Linear 2')
    await expect(
      renameAccount({ ...owner(), userId: otherId }, second.id, 'Outra'),
    ).rejects.toMatchObject({ code: 'linear_not_found' })
    await expect(
      renameAccount(owner(), `key:${new ObjectId().toHexString()}`, 'Outra'),
    ).rejects.toMatchObject({ code: 'linear_not_found' })
    await expect(renameAccount(owner(), 'not-an-id', 'Outra')).rejects.toMatchObject({
      code: 'linear_not_found',
    })
    for (let n = 3; n <= 10; n++) {
      const view = await connectAccount(
        owner(),
        linear.addAccount(`n${String(n)}`).token,
        deps(linear),
      )

      expect(view.name).toBe(n === 3 ? 'Linear 3' : `Linear ${String(n)}`)
    }
    const existing = await connectAccount(owner(), linear.accounts[0]!.token, deps(linear))

    expect(existing.id).toBe(first.id)
    await expect(
      connectAccount(owner(), linear.addAccount('eleven').token, deps(linear)),
    ).rejects.toMatchObject({ status: 409, code: 'linear_too_many' })
  })

  test('disconnecting removes only the own key; leaving the team erases them', async () => {
    const linear = fakeLinear()
    const view = await connectAccount(owner(), linear.addAccount('a').token, deps(linear))

    await expect(disconnectAccount({ ...owner(), userId: otherId }, view.id)).rejects.toMatchObject(
      { code: 'linear_not_found' },
    )
    await disconnectAccount(owner(), view.id)
    expect(await linearKeys().countDocuments({})).toBe(0)
    await connectAccount(owner(), linear.addAccount('b').token, deps(linear))
    await connectAccount(
      { ...owner(), userId: otherId },
      linear.addAccount('c').token,
      deps(linear),
    )
    await revokeDepartedMember(teamId, userId, { actorUserId: adminId, via: 'team_removal' })
    expect(await linearKeys().countDocuments({})).toBe(1)
    const entry = MEXERICA_TEAM_DATA.find((each) => each.collection === 'mexerica_linear_keys')

    expect(entry).toBeDefined()
    await entry!.eraseTeam!(teamId)
    expect(await linearKeys().countDocuments({})).toBe(0)
  })

  test('lists key, OAuth and team workspace accounts with the right management rights', async () => {
    const linear = fakeLinear()

    await connectAccount(owner(), linear.addAccount('a').token, deps(linear))
    const credId = new ObjectId()
    const reconnectId = new ObjectId()

    await personalCredentials().insertMany([
      {
        _id: credId,
        userId,
        provider: 'linear',
        providerUserId: 'user-oauth',
        login: 'Ana OAuth',
        workspaceId: 'ws-oauth',
        workspaceName: 'Org OAuth',
        encryptedAccessToken: envelope('access'),
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        createdAt: new Date('2026-12-02T10:00:00Z'),
        updatedAt: new Date('2026-12-02T10:00:00Z'),
      },
      {
        _id: reconnectId,
        userId,
        provider: 'linear',
        providerUserId: 'user-reconnect',
        login: 'Ana Reconnect',
        workspaceId: 'ws-reconnect',
        workspaceName: 'Org Reconnect',
        encryptedAccessToken: envelope('access'),
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        reconnectRequiredAt: new Date(),
        createdAt: new Date('2026-12-03T10:00:00Z'),
        updatedAt: new Date('2026-12-03T10:00:00Z'),
      },
      {
        _id: new ObjectId(),
        userId,
        provider: 'github',
        providerUserId: 'gh',
        login: 'ana-gh',
        encryptedAccessToken: envelope('access'),
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never)
    const sharedId = new ObjectId()
    const privateId = new ObjectId()
    const otherPrivateId = new ObjectId()
    const membersId = new ObjectId()

    await teamByosBindings().insertOne({
      _id: new ObjectId(teamId),
      linearWorkspaces: [
        workspaceBinding(sharedId, 'shared', {
          memberAllowList: ['*'],
          ownerUserId: adminId,
          updatedAt: new Date(),
          updatedBy: adminId,
        }),
        workspaceBinding(privateId, 'private', {
          memberAllowList: [userId],
          ownerUserId: userId,
          updatedAt: new Date(),
          updatedBy: userId,
        }),
        workspaceBinding(otherPrivateId, 'other-private', {
          memberAllowList: [otherId],
          ownerUserId: otherId,
          updatedAt: new Date(),
          updatedBy: otherId,
        }),
        workspaceBinding(membersId, 'members', {
          memberAllowList: [userId, otherId],
          ownerUserId: adminId,
          updatedAt: new Date(),
          updatedBy: adminId,
        }),
      ],
    } as never)
    const accounts = await listAccounts(owner())

    expect(accounts.map((each) => each.id)).toEqual([
      expect.stringMatching(/^key:/u),
      `oauth:${credId.toHexString()}`,
      `oauth:${reconnectId.toHexString()}`,
      `workspace:${sharedId.toHexString()}`,
      `workspace:${privateId.toHexString()}`,
      `workspace:${membersId.toHexString()}`,
    ])
    const oauth = accounts.find((each) => each.id === `oauth:${credId.toHexString()}`)!

    expect(oauth).toMatchObject({
      source: 'oauth',
      name: 'Org OAuth',
      linearUser: 'Ana OAuth',
      organization: { name: 'Org OAuth', urlKey: null },
      tokenTail: null,
      status: 'active',
      canManage: true,
      bots: [],
      newBots: ['read', 'create', 'edit', 'comment'],
      createdAt: '2026-12-02T10:00:00.000Z',
    })
    expect(accounts.find((each) => each.id === `oauth:${reconnectId.toHexString()}`)!.status).toBe(
      'reconnect',
    )
    const workspace = accounts.find((each) => each.id === `workspace:${sharedId.toHexString()}`)!

    expect(workspace).toMatchObject({
      source: 'workspace',
      name: 'shared',
      linearUser: 'Pessoa Linear',
      organization: { name: 'Workspace shared', urlKey: 'shared' },
      tokenTail: null,
      status: 'active',
      canManage: false,
      bots: [],
      newBots: ['read', 'create', 'edit', 'comment'],
      createdAt: '2026-12-01T12:00:00.000Z',
    })
    expect(
      (await listAccounts(owner({ teamRole: 'ADMINISTRATOR' }))).some(
        (each) => each.id === `workspace:${sharedId.toHexString()}` && each.canManage,
      ),
    ).toBe(true)
    expect(
      (await listAccounts(owner({ teamRole: 'VIEWER' }))).map((each) => each.id),
    ).not.toContain(`workspace:${sharedId.toHexString()}`)
    expect((await listAccounts(owner({ teamRole: 'VIEWER' }))).map((each) => each.id)).toContain(
      `workspace:${privateId.toHexString()}`,
    )
  })

  test('the status contract and disabled switch follow the agreed shape', async () => {
    const linear = fakeLinear()

    config.byos.linear.clientId = 'client-test'
    config.byos.linear.clientSecret = 'secret-test'
    config.byos.linear.setupRedirect = 'https://unit-test.invalid/linear/setup'
    await connectAccount(owner(), linear.addAccount('a').token, deps(linear))
    const status = await linearStatus(owner())

    expect(status).toEqual({
      version: 1,
      enabled: true,
      capabilities: {
        accounts: true,
        keys: true,
        oauth: true,
        workspace: true,
        grants: true,
        tools: true,
        projectLinks: false,
        links: true,
        linkedTask: 1,
      },
      accounts: [expect.objectContaining({ source: 'key' })],
    })
    expect(Object.keys(status.capabilities).sort((a, b) => a.localeCompare(b))).toEqual([
      'accounts',
      'grants',
      'keys',
      'linkedTask',
      'links',
      'oauth',
      'projectLinks',
      'tools',
      'workspace',
    ])
    process.env.MEXERICA_LINEAR = 'off'
    expect(await linearStatus(owner())).toEqual({
      version: 1,
      enabled: false,
      capabilities: {
        accounts: false,
        keys: false,
        oauth: false,
        workspace: false,
        grants: false,
        tools: false,
        projectLinks: false,
        links: false,
      },
      accounts: [],
    })
  })

  test('the routes accept the person in the app, refuse tokens and hide disabled routes', async () => {
    const linear = fakeLinear()
    const ana = linear.addAccount('ana', { token: KEY_A })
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
    root.route('/', createLinearRoutes(deps(linear)).team)
    const send = (method: string, path: string, body?: unknown, kind = 'app') =>
      root.request(path, {
        method,
        headers: { 'content-type': 'application/json', 'x-test': kind },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    const log = spyOn(observability, 'logEvent').mockImplementation(() => {})

    try {
      const empty = (await (await send('GET', '/')).json()) as {
        enabled: boolean
        accounts: unknown[]
      }

      expect(empty).toMatchObject({ enabled: true, accounts: [] })
      const created = await send('POST', '/keys', { key: ana.token })
      const view = (await created.json()) as { id: string; tokenTail: string }

      expect(created.status).toBe(201)
      expect(view.tokenTail).toBe(KEY_A.slice(-4))
      const responseText = JSON.stringify(await (await send('GET', '/')).json())

      expect(responseText).not.toContain(KEY_A)
      expect(JSON.stringify(log.mock.calls)).not.toContain(KEY_A)
      expect((await send('POST', '/keys', { key: ana.token }, 'cli')).status).toBe(403)
      expect(
        (await send('PATCH', `/keys/${encodeURIComponent(view.id)}`, { name: 'Trabalho' })).status,
      ).toBe(200)
      expect((await send('PATCH', `/keys/${view.id}`, { name: 'Trabalho 2' })).status).toBe(200)
      expect((await send('DELETE', `/keys/${view.id}`)).status).toBe(204)
      process.env.MEXERICA_LINEAR = 'false'
      expect((await send('POST', '/keys', { key: ana.token })).status).toBe(404)
      expect(await (await send('GET', '/')).json()).toMatchObject({
        enabled: false,
        accounts: [],
      })
    } finally {
      log.mockRestore()
    }
  })
})
