import { validManifest } from '@mexerica/plugin-sdk/testing'
import { describe, expect, test } from 'bun:test'

import { decide, declarationFingerprint, permissionKey } from './policy'
import { PluginStoreCorrupt } from './store'

import type { AuthContext, PolicyDeps, Request } from './policy'
import type { InstanceKey, InstanceRow, Lookup } from './store'

const manifest = validManifest({
  id: 'acme.notes',
  origin: 'installed',
  kind: ['tool'],
  entry: { backend: 'acme.notes' },
  slots: [],
  permissions: [
    {
      operation: 'read',
      resource: 'note',
      scopes: ['team', 'user', 'bot', 'channel'],
      purpose: 'Read notes.',
    },
    { operation: 'read', resource: 'solo', scopes: ['user'], purpose: 'Read solo notes.' },
  ],
})
const fingerprint = declarationFingerprint(manifest)
const action = { operation: 'read', resource: 'note' } as const
const req: Request = { pluginId: manifest.id, instanceId: 'main', action }
const auth: AuthContext = { teamId: 't1', userId: 'u1' }
const botAuth: AuthContext = { ...auth, botId: 'b1' }
const keyName = (k: InstanceKey) => `${k.subjectKind}:${k.subjectId}`

function row(key: InstanceKey, over: Partial<InstanceRow> = {}): InstanceRow {
  return {
    ...key,
    _id: keyName(key),
    desired: 'active',
    effective: 'active',
    revision: 1,
    generation: 0,
    declaration: { version: '1.0.0', fingerprint },
    approved: [permissionKey(action)],
    denied: [],
    consents: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  }
}

type Rows = Record<string, Partial<InstanceRow> | 'throw'>

function deps(rows: Rows, extra: Partial<PolicyDeps> = {}): PolicyDeps {
  return {
    store: {
      async get(key): Promise<Lookup> {
        const over = rows[keyName(key)]

        if (over === 'throw') throw new Error('db down')

        return over ? { found: true, row: row(key, over) } : { found: false }
      },
    },
    manifests: (id) => (id === manifest.id ? manifest : undefined),
    serverAllows: () => true,
    ...extra,
  }
}

const grantedAll: Rows = { 'team:t1': {}, 'user:u1': {}, 'bot:b1': {} }

describe('effective permission of a new plugin', () => {
  test('is allowed only when every layer grants it', async () => {
    expect(await decide(deps(grantedAll), botAuth, req)).toEqual({ allow: true, reason: 'allowed' })
  })

  test('a plugin nobody activated is off', async () => {
    expect((await decide(deps({}), auth, req)).reason).toBe('team_not_approved')
  })

  test('the declaration, the server, the team, the holder and the Bot each can say no', async () => {
    const other = { ...req, action: { operation: 'send', resource: 'note' } } as const

    expect((await decide(deps(grantedAll), botAuth, other)).reason).toBe('not_declared')
    expect(
      (await decide(deps(grantedAll), botAuth, { ...req, pluginId: 'acme.other' })).reason,
    ).toBe('not_declared')
    expect(
      (await decide(deps(grantedAll, { serverAllows: () => false }), botAuth, req)).reason,
    ).toBe('server_denied')
    expect(
      (await decide(deps({ ...grantedAll, 'team:t1': { desired: 'inactive' } }), botAuth, req))
        .reason,
    ).toBe('team_not_approved')
    expect(
      (await decide(deps({ ...grantedAll, 'user:u1': { approved: [] } }), botAuth, req)).reason,
    ).toBe('holder_not_granted')
    expect((await decide(deps({ 'team:t1': {}, 'user:u1': {} }), botAuth, req)).reason).toBe(
      'bot_not_granted',
    )
  })

  test('a Bot without its own explicit grant neither lists nor uses it, though the person has it', async () => {
    expect((await decide(deps({ 'team:t1': {}, 'user:u1': {} }), auth, req)).allow).toBe(true)
    expect((await decide(deps({ 'team:t1': {}, 'user:u1': {} }), botAuth, req)).allow).toBe(false)
  })

  test('a channel needs its own grant and a permission declared for channels', async () => {
    const channel = { ...botAuth, channelId: 'c1' }

    expect((await decide(deps(grantedAll), channel, req)).reason).toBe('channel_not_granted')
    expect((await decide(deps({ ...grantedAll, 'channel:c1': {} }), channel, req)).allow).toBe(true)
    const solo = { ...req, action: { operation: 'read', resource: 'solo' } } as const

    expect((await decide(deps(grantedAll), botAuth, solo)).reason).toBe('not_declared')
  })

  test('a denial wins over an approval and a changed declaration needs a new approval', async () => {
    const denied = { denied: [permissionKey(action)] }
    const stale = { declaration: { version: '0.9.0', fingerprint: 'old' } }

    expect((await decide(deps({ ...grantedAll, 'user:u1': denied }), botAuth, req)).allow).toBe(
      false,
    )
    expect((await decide(deps({ ...grantedAll, 'team:t1': stale }), botAuth, req)).allow).toBe(
      false,
    )
    expect(
      (await decide(deps({ ...grantedAll, 'user:u1': { effective: 'error' } }), botAuth, req))
        .allow,
    ).toBe(false)
  })

  test('a store failure or a corrupt row denies instead of reading as absence', async () => {
    expect((await decide(deps({ ...grantedAll, 'user:u1': 'throw' }), botAuth, req)).reason).toBe(
      'unavailable',
    )
    const corrupt = deps(grantedAll, {
      store: {
        get: async () => {
          throw new PluginStoreCorrupt()
        },
      },
    })

    expect((await decide(corrupt, botAuth, req)).allow).toBe(false)
    expect(
      (
        await decide(
          deps(grantedAll, {
            serverAllows: () => {
              throw new Error('x')
            },
          }),
          botAuth,
          req,
        )
      ).allow,
    ).toBe(false)
  })

  test('the identity claimed in the request is ignored', async () => {
    const forged = { ...req, userId: 'u2', teamId: 't2', botId: 'b1' } as Request

    expect((await decide(deps({ 'team:t1': {}, 'user:u2': {} }), auth, forged)).allow).toBe(false)
    expect((await decide(deps({ 'team:t1': {}, 'user:u1': {} }), auth, forged)).allow).toBe(true)
    expect((await decide(deps(grantedAll), { teamId: '', userId: 'u1' }, req)).reason).toBe(
      'unavailable',
    )
  })
})

describe('legacy plugins', () => {
  const legacyReq: Request = { pluginId: 'mexerica.gmail', instanceId: 'main', action }
  const legacy = (old: boolean | (() => boolean)) => ({
    ids: new Set(['mexerica.gmail']),
    decide: typeof old === 'function' ? old : () => old,
  })
  const run = (rows: Rows, old: boolean | (() => boolean), who = auth) =>
    decide(deps(rows, { legacy: legacy(old) }), who, legacyReq)

  test('with no overlay the old policy decides alone, whichever way', async () => {
    expect((await run({}, true)).allow).toBe(true)
    expect((await run({}, false)).allow).toBe(false)
    expect((await run({}, true, botAuth)).allow).toBe(true)
  })

  test('an overlay never widens: it cannot turn an old no into a yes', async () => {
    expect((await run({ 'team:t1': {}, 'user:u1': {} }, false)).reason).toBe('legacy_denied')
  })

  test('an overlay restricts, and its denials persist', async () => {
    expect((await run({ 'team:t1': { desired: 'inactive' } }, true)).reason).toBe('overlay_denied')
    expect((await run({ 'user:u1': { desired: 'revoked' } }, true)).allow).toBe(false)
    expect(
      (await run({ 'bot:b1': { denied: [permissionKey(action)] } }, true, botAuth)).allow,
    ).toBe(false)
    expect((await run({ 'team:t1': { approved: [], desired: 'active' } }, true)).allow).toBe(true)
  })

  test('an error in the old policy or in the overlay lookup denies', async () => {
    expect(
      (
        await run({}, () => {
          throw new Error('x')
        })
      ).allow,
    ).toBe(false)
    expect((await run({ 'user:u1': 'throw' }, true)).reason).toBe('unavailable')
  })

  test('without a legacy policy injected the plugin is treated as new and stays off', async () => {
    expect((await decide(deps({}), auth, legacyReq)).allow).toBe(false)
  })
})
