import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { buildAtlasError } from '../../atlas/error.ts'
import { AccountChangedError } from '../../auth-session.ts'
import { generateDeviceKey, unwrap, wrap } from '../../vault/crypto.ts'
import { unwrapEntryKey, wrapEntryKey } from '../vault-entries/seal.ts'
import { printOf } from '../vault-trust.ts'

import {
  deriveKey,
  endorsementMac,
  endorsementMatches,
  openVaultKey,
  sealVaultKey,
} from './crypto.ts'
import { vaultPassword } from './service.ts'
import { someUnread, trustEndorsed, vaultSync } from './sync.ts'

import type {
  VaultPasswordStatus,
  VaultPasswordWindowApi,
} from '../../../src/mexerica/vault-password/contract'
import type { ListedWrap, OldWraps, PasswordApi, PasswordRecord, Wrap } from './api.ts'
import type { PasswordDeps } from './service.ts'

type Service = ReturnType<typeof vaultPassword>

// Fictional people, devices and keys; Argon2id at its floor so the tests stay quick.
const USER = '64b5f1c2e4b0a1d2c3e4f5a6'
const KDF = { name: 'argon2id' as const, memoryKiB: 19_456, iterations: 2, parallelism: 1 }
const b64 = (bytes: Buffer) => bytes.toString('base64')

function device(id: string, state: 'pending' | 'enrolled' = 'enrolled') {
  const key = generateDeviceKey()

  return { id, name: id, state, publicKey: b64(key.publicKey), privateKey: key.privateKey }
}

async function recordFor(secret: string, vault = generateDeviceKey()): Promise<PasswordRecord> {
  const salt = b64(randomBytes(16))
  const publicKey = b64(vault.publicKey)
  const derived = await deriveKey('password', secret, Buffer.from(salt, 'base64'), KDF)

  return {
    id: 'record-1',
    version: 1,
    kind: 'password',
    kdf: KDF,
    salt,
    publicKey,
    sealed: sealVaultKey(derived, vault.privateKey, {
      userId: USER,
      kind: 'password',
      kdf: KDF,
      salt,
      publicKey,
    }),
    endorsements: [],
  }
}

/** A server and keychain in memory: what each call received. */
function world(opts: {
  me: ReturnType<typeof device>
  others?: ReturnType<typeof device>[]
  record?: PasswordRecord | null
  /** What the server lists in place of the devices' own public keys. */
  listedKeys?: Record<string, string>
  /** What the server sends back in place of the record it was given. */
  stored?: (write: PasswordRecord) => PasswordRecord
  removed?: boolean
  /** What `GET /wraps` lists, and whether the server takes wraps with a new Vault key. */
  wraps?: ListedWrap[]
  takesWraps?: boolean
  /** What this device does not read, asked on a server that takes none. */
  unread?: string[]
}) {
  const calls: { name: string; args: unknown[] }[] = []
  let kept: { publicKey: string; privateKey: string } | null = null
  const listed = [...(opts.removed ? [] : [opts.me]), ...(opts.others ?? [])].map((one) => ({
    ...one,
    publicKey: opts.listedKeys?.[one.id] ?? one.publicKey,
  }))
  const api = {
    userId: async () => USER,
    device: async () => ({ deviceId: opts.me.id, privateKey: b64(opts.me.privateKey) }),
    available: async () => true,
    takesWraps: async () => opts.takesWraps ?? true,
    record: async () => opts.record ?? null,
    put: async (write: unknown) => {
      calls.push({ name: 'put', args: [write] })

      const password = { id: 'record-2', version: 1, ...(write as object) } as PasswordRecord

      return { password: opts.stored ? opts.stored(password) : password }
    },
    endorse: async (...args: unknown[]) => void calls.push({ name: 'endorse', args }),
    challenge: async (deviceId: string) => {
      calls.push({ name: 'challenge', args: [deviceId] })

      return {
        challengeId: 'c-1',
        ephemeral: b64(generateDeviceKey().publicKey),
        nonce: b64(randomBytes(32)),
      }
    },
    enroll: async (...args: unknown[]) => void calls.push({ name: 'enroll', args }),
    wraps: async () => opts.wraps ?? [],
    putWraps: async (...args: unknown[]) => void calls.push({ name: 'putWraps', args }),
  } as unknown as PasswordApi
  const deps: Partial<PasswordDeps> = {
    api,
    devices: async () => listed.map(({ privateKey: _p, ...one }) => one),
    loadKey: async () => kept,
    saveKey: async (key) => {
      kept = key
    },
    forgetKey: async () => {
      calls.push({ name: 'forgetKey', args: [] })
      kept = null
    },
    sync: async (at, _known, putWraps) => {
      calls.push({ name: 'sync', args: [at] })
      await putWraps([])

      return { healed: 0, wrapped: 0 }
    },
    someUnread: async (_ownId, wraps) => wraps.some((one) => opts.unread?.includes(one.ref)),
    trustEndorsed: async () => 0,
    trusted: async () =>
      new Set((opts.others ?? []).map((one) => `${one.id}\t${printOf(one.publicKey)}`)),
  }

  return {
    calls,
    deps,
    kept: () => kept,
    keep: (key: { publicKey: string; privateKey: string }) => {
      kept = key
    },
  }
}

test('a device in the Vault creates the password: the seal opens only with it, and it endorses what it trusts', async () => {
  const me = device('laptop')
  const phone = device('phone')
  const w = world({ me, others: [phone] })
  const service = vaultPassword(w.deps)

  await assert.rejects(service.create('password', 'too short'))
  await service.create('password', 'café na varanda às sete')
  const put = w.calls.find((c) => c.name === 'put')!.args[0] as PasswordRecord & {
    previous: string | null
  }

  assert.equal(put.previous, null)
  assert.deepEqual(put.endorsements.map((e) => e.deviceId).sort(), ['laptop', 'phone'])
  const derived = await deriveKey(
    'password',
    'café na varanda às sete',
    Buffer.from(put.salt, 'base64'),
    put.kdf,
  )
  const opened = openVaultKey(derived, put.sealed, { userId: USER, ...put })

  assert.ok(opened)
  assert.equal(w.kept()?.privateKey, b64(opened))
  for (const one of put.endorsements) {
    const listed = one.deviceId === 'laptop' ? me : phone

    assert.ok(
      endorsementMatches(opened, one.mac, {
        userId: USER,
        deviceId: one.deviceId,
        devicePublicKey: listed.publicKey,
      }),
    )
  }
  assert.ok(w.calls.some((c) => c.name === 'sync'))
})

test('a waiting computer joins with the password alone; a wrong one asks nothing of the server', async () => {
  const me = device('new-mac', 'pending')
  const vault = generateDeviceKey()
  const record = await recordFor('café na varanda às sete', vault)
  const w = world({ me, record })
  const service = vaultPassword(w.deps)

  await assert.rejects(service.unlock('not the vault password'), /not the vault password/)
  assert.equal(w.calls.length, 0)
  await service.unlock('café na varanda às sete')
  assert.deepEqual(w.calls.find((c) => c.name === 'challenge')?.args, ['new-mac'])
  const [challengeId, answer, endorsement] = w.calls.find((c) => c.name === 'enroll')!
    .args as string[]

  assert.equal(challengeId, 'c-1')
  assert.equal(answer.length, 44)
  assert.ok(
    endorsementMatches(vault.privateKey, endorsement, {
      userId: USER,
      deviceId: 'new-mac',
      devicePublicKey: me.publicKey,
    }),
  )
  assert.equal(w.kept()?.publicKey, record.publicKey)
})

test('a device already in the Vault types it once: it endorses itself, nothing enrolls', async () => {
  const me = device('laptop')
  const record = await recordFor('café na varanda às sete')
  const w = world({ me, record })

  await vaultPassword(w.deps).unlock('café na varanda às sete')
  assert.equal(w.calls.filter((c) => c.name === 'enroll').length, 0)
  assert.equal(w.calls.filter((c) => c.name === 'endorse').length, 1)
})

test('changing the password needs the Vault key here; a fresh key is a new Vault key', async () => {
  const me = device('laptop')
  const vault = generateDeviceKey()
  const record = await recordFor('café na varanda às sete', vault)
  const w = world({ me, record })
  const service = vaultPassword(w.deps)

  await assert.rejects(
    service.create('password', 'outra frase bem comprida aqui'),
    /current vault password/,
  )
  await service.unlock('café na varanda às sete')
  await service.create('password', 'outra frase bem comprida aqui')
  const same = w.calls.findLast((c) => c.name === 'put')!.args[0] as PasswordRecord & {
    previous: string
  }

  assert.equal(same.publicKey, record.publicKey)
  assert.equal(same.previous, record.id)
})

test('only devices the Vault key endorses are trusted, never one the server endorsed on its own', async () => {
  const vault = generateDeviceKey()
  const phone = device('phone')
  const tablet = device('tablet')
  const trusted: string[] = []
  const record = {
    ...(await recordFor('café na varanda às sete', vault)),
    endorsements: [
      {
        deviceId: 'phone',
        mac: endorsementMac(vault.privateKey, {
          userId: USER,
          deviceId: 'phone',
          devicePublicKey: phone.publicKey,
        }),
      },
      { deviceId: 'tablet', mac: b64(randomBytes(32)) },
    ],
  }
  const added = await trustEndorsed(
    record,
    vault.privateKey,
    { userId: USER, ownId: 'laptop' },
    {
      devices: async () => [phone, tablet].map(({ privateKey: _p, ...one }) => one),
      trusted: async () => new Set(),
      trust: async (print, id) => void trusted.push(`${id}\t${print}`),
    },
  )

  assert.equal(added, 1)
  assert.deepEqual(trusted, [`phone\t${printOf(phone.publicKey)}`])
})

test('sync takes in an item only the Vault key reaches, and wraps for it what this device reads', async () => {
  const me = device('new-mac')
  const vault = generateDeviceKey()
  const keyA = randomBytes(32)
  const keyB = randomBytes(32)
  const items: Record<
    string,
    { ciphertext: string; keys: { deviceId: string; wrapped: string }[]; updatedAt: string }
  > = {
    ONLY_VAULT: {
      ciphertext: 'c2VhbGVk',
      keys: [{ deviceId: 'laptop', wrapped: 'x' }],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    MINE: {
      ciphertext: 'c2VhbGVk',
      keys: [
        { deviceId: 'new-mac', wrapped: wrap(keyB, 'MINE', Buffer.from(me.publicKey, 'base64')) },
      ],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  }
  const puts: unknown[] = []
  const written: Wrap[] = []
  const sync = vaultSync({
    items: async () =>
      Object.entries(items).map(([name, one]) => ({
        name,
        updatedAt: one.updatedAt,
        deviceIds: one.keys.map((k) => k.deviceId),
      })),
    call: (async (method: string, route: string, body?: unknown) => {
      if (route === '/mexerica-vault/entries') return { entries: [] }
      const name = route.split('/').at(-1)!

      if (method === 'GET') return { item: items[name] }
      puts.push(body)

      return { item: { updatedAt: '2026-01-01T00:00:01.000Z' } }
    }) as never,
  })
  const result = await sync(
    {
      userId: USER,
      own: { deviceId: me.id, privateKey: me.privateKey },
      vault: { privateKey: vault.privateKey, publicKey: vault.publicKey },
    },
    [
      {
        target: 'item',
        ref: 'ONLY_VAULT',
        revision: '2026-01-01T00:00:00.000Z',
        wrapped: wrap(keyA, 'ONLY_VAULT', vault.publicKey),
        stale: false,
      },
    ],
    async (wraps) => void written.push(...wraps),
  )

  assert.deepEqual(result, { healed: 1, wrapped: 2 })
  const healed = puts[0] as { keys: { deviceId: string }[]; updatedAt: string }

  assert.deepEqual(
    healed.keys.map((k) => k.deviceId),
    ['laptop', 'new-mac'],
  )
  assert.deepEqual(
    written.map((one) => [one.ref, one.revision]),
    [
      ['ONLY_VAULT', '2026-01-01T00:00:01.000Z'],
      ['MINE', '2026-01-01T00:00:00.000Z'],
    ],
  )
})

test('this device is endorsed only under the public key it holds, never the one the server lists', async () => {
  const me = device('laptop')
  const record = await recordFor('café na varanda às sete')
  const swapped = b64(generateDeviceKey().publicKey)
  const joining = world({
    me: { ...me, state: 'pending' },
    record,
    listedKeys: { laptop: swapped },
  })

  await assert.rejects(
    vaultPassword(joining.deps).unlock('café na varanda às sete'),
    /does not match/,
  )
  assert.deepEqual(joining.calls, [])
  assert.equal(joining.kept(), null)

  const creating = world({ me, listedKeys: { laptop: swapped } })

  await assert.rejects(
    vaultPassword(creating.deps).create('password', 'café na varanda às sete'),
    /does not match/,
  )
  assert.deepEqual(creating.calls, [])
})

test('a record the server stores under another Vault key is not kept and nothing is wrapped for it', async () => {
  const me = device('laptop')
  const other = b64(generateDeviceKey().publicKey)
  const w = world({ me, stored: (write) => ({ ...write, publicKey: other }) })

  await assert.rejects(
    vaultPassword(w.deps).create('password', 'café na varanda às sete'),
    /does not match/,
  )
  assert.equal(w.kept(), null)
  assert.equal(w.calls.filter((c) => c.name === 'sync').length, 0)
})

test('a kept Vault key whose private half does not yield the record key is not used', async () => {
  const me = device('laptop')
  const record = await recordFor('café na varanda às sete')
  const w = world({ me, record })

  w.keep({ publicKey: record.publicKey, privateKey: b64(generateDeviceKey().privateKey) })
  const status: VaultPasswordStatus = await vaultPassword(w.deps).status()

  assert.equal(status.unlockedHere, false)
  await vaultPassword(w.deps).sync()
  assert.equal(w.calls.filter((c) => c.name === 'sync').length, 0)
})

test('a device removed from the Vault forgets the Vault key it kept', async () => {
  const me = device('laptop')
  const vault = generateDeviceKey()
  const record = await recordFor('café na varanda às sete', vault)
  const w = world({ me, record, removed: true })

  w.keep({ publicKey: record.publicKey, privateKey: b64(vault.privateKey) })
  await vaultPassword(w.deps).sync()
  assert.equal(w.kept(), null)
  assert.equal(w.calls.filter((c) => c.name === 'sync').length, 0)
})

test('a fresh Vault key replaces the old one: the old key stops opening the new seal and wraps go to the new key', async () => {
  const me = device('laptop')
  const old = generateDeviceKey()
  const record = await recordFor('café na varanda às sete', old)
  const w = world({ me, record })
  const service = vaultPassword(w.deps)

  await service.unlock('café na varanda às sete')
  await service.create('password', 'outra frase bem comprida aqui', true)
  const put = w.calls.findLast((c) => c.name === 'put')!.args[0] as PasswordRecord

  assert.notEqual(put.publicKey, record.publicKey)
  assert.equal(w.kept()?.publicKey, put.publicKey)
  assert.notEqual(w.kept()?.privateKey, b64(old.privateKey))
  const derived = await deriveKey(
    'password',
    'café na varanda às sete',
    Buffer.from(put.salt, 'base64'),
    put.kdf,
  )

  assert.equal(openVaultKey(derived, put.sealed, { userId: USER, ...put }), null)
  const at = w.calls.findLast((c) => c.name === 'sync')!.args[0] as {
    vault: { publicKey: Buffer }
  }

  assert.equal(b64(at.vault.publicKey), put.publicKey)
  assert.equal(w.calls.findLast((c) => c.name === 'putWraps')?.args[0], put.publicKey)
})

const OTHER = 'outra frase bem comprida aqui'

/** The old key's wraps: an item, a stale one, an entry, and one no key opens. */
function wrapped(old: ReturnType<typeof generateDeviceKey>) {
  const [item, entry] = [randomBytes(32), randomBytes(32)]
  const at = { userId: USER, id: '0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233' }
  const revision = '2026-01-01T00:00:00.000Z'
  const one = (ref: string, key: Buffer, stale = false): ListedWrap => ({
    target: 'item',
    ref,
    revision,
    wrapped: wrap(key, ref, old.publicKey),
    stale,
  })
  const listed: ListedWrap[] = [
    one('ONE', item),
    one('OLDER', item, true),
    {
      target: 'entry',
      ref: at.id,
      revision: '3',
      wrapped: wrapEntryKey(entry, at, old.publicKey),
      stale: false,
    },
    { ...one('DAMAGED', item), wrapped: b64(randomBytes(80)) },
  ]

  return { listed, item, entry, at, revision }
}

test('a fresh Vault key takes every wrap the old one opens with it, read here or not', async () => {
  const me = device('laptop')
  const old = generateDeviceKey()
  const { listed, item, entry, at, revision } = wrapped(old)
  const w = world({
    me,
    record: await recordFor('café na varanda às sete', old),
    wraps: listed,
    unread: listed.map((one) => one.ref),
  })
  const service = vaultPassword(w.deps)

  await service.unlock('café na varanda às sete')
  await service.create('password', OTHER, true)
  const put = w.calls.findLast((c) => c.name === 'put')!.args[0] as OldWraps
  const now = Buffer.from(w.kept()!.privateKey, 'base64')
  const [one, older, third] = put.wraps

  assert.deepEqual(
    put.wraps.map(({ target, ref, revision }) => ({ target, ref, revision })),
    listed.slice(0, 3).map(({ target, ref, revision }) => ({ target, ref, revision })),
  )
  assert.deepEqual(unwrap(one.wrapped, 'ONE', now), item)
  assert.deepEqual(unwrap(older.wrapped, 'OLDER', now), item)
  assert.deepEqual(unwrapEntryKey(third.wrapped, at, now), entry)
  assert.throws(() => unwrap(one.wrapped, 'ONE', old.privateKey))
  assert.deepEqual(put.unopened, [{ target: 'item', ref: 'DAMAGED', revision }])
  // The same key sealed again sends none: the server keeps them.
  await vaultPassword({
    ...w.deps,
    api: { ...w.deps.api!, record: async () => ({ ...put, id: 'record-2' }) as never },
  }).create('password', 'café na varanda às sete')
  assert.equal('wraps' in (w.calls.findLast((c) => c.name === 'put')!.args[0] as object), false)
})

test('on an older server, no fresh key is made while the old one opens what this device does not', async () => {
  const me = device('laptop')
  const old = generateDeviceKey()
  const { listed } = wrapped(old)
  const record = await recordFor('café na varanda às sete', old)
  const make = (unread: string[]) => {
    const w = world({ me, record, wraps: listed, takesWraps: false, unread })

    w.keep({ publicKey: record.publicKey, privateKey: b64(old.privateKey) })

    return w
  }
  const waiting = make(['ONE'])

  await assert.rejects(
    vaultPassword(waiting.deps).create('password', OTHER, true),
    /have not reached this device yet/,
  )
  // A pass went first, under the old key, and nothing changed.
  assert.deepEqual(
    waiting.calls.map((c) => c.name),
    ['sync', 'putWraps'],
  )
  assert.equal(waiting.kept()?.publicKey, record.publicKey)
  // Stale ones and one no key opens never hold it back, and the server gets no field it refuses.
  const ready = make(['OLDER', 'DAMAGED'])

  await vaultPassword(ready.deps).create('password', OTHER, true)
  const put = ready.calls.find((c) => c.name === 'put')!.args[0] as object

  assert.equal('wraps' in put || 'unopened' in put, false)
  // A pass that fails leaves the password as it was.
  const cut = make([])

  await assert.rejects(
    vaultPassword({
      ...cut.deps,
      sync: async () => {
        throw new Error('fetch failed')
      },
    }).create('password', OTHER, true),
    /fetch failed/,
  )
  assert.deepEqual(cut.calls, [])
})

test('an item or entry counts as read here only when the lists say so', async () => {
  const wraps = [
    { target: 'item' as const, ref: 'ONE', revision: 'r', wrapped: 'w' },
    { target: 'entry' as const, ref: 'e-1', revision: '1', wrapped: 'w' },
  ]
  const asked = (mine: string[], entries: () => Promise<unknown>) =>
    someUnread('laptop', wraps, {
      items: async () => [{ name: 'ONE', updatedAt: 'r', deviceIds: mine }],
      call: entries as never,
    })
  const entry = async () => ({ entries: [{ id: 'e-1', keys: [{ deviceId: 'laptop' }] }] })

  assert.equal(await asked(['laptop', 'phone'], entry), false)
  assert.equal(await asked(['phone'], entry), true)
  assert.equal(await asked(['laptop'], async () => ({ entries: [] })), true)
  assert.equal(await asked(['laptop'], () => Promise.reject(new Error('fetch failed'))), true)
})

type PreloadApi = (typeof import('./preload.ts'))['vaultPasswordPreloadApi']
export const preloadMatchesWindow: PreloadApi extends VaultPasswordWindowApi ? true : never = true

test('a list that names a device twice is refused before anything is endorsed or stored', async () => {
  const me = device('laptop')
  const twin = { ...device('laptop'), name: 'laptop twin' }
  const creating = world({ me, others: [twin] })

  await assert.rejects(
    vaultPassword(creating.deps).create('password', 'café na varanda às sete'),
    /does not match/,
  )
  assert.deepEqual(creating.calls, [])
  assert.equal(creating.kept(), null)

  const record = await recordFor('café na varanda às sete')
  const joining = world({ me: { ...me, state: 'pending' }, others: [twin], record })

  await assert.rejects(
    vaultPassword(joining.deps).unlock('café na varanda às sete'),
    /does not match/,
  )
  assert.deepEqual(joining.calls, [])
})

test('this device is endorsed once, under the key it holds', async () => {
  const me = device('laptop')
  const w = world({ me, others: [device('phone')] })

  await vaultPassword(w.deps).create('password', 'café na varanda às sete')
  const put = w.calls.find((c) => c.name === 'put')!.args[0] as PasswordRecord
  const own = put.endorsements.filter((one) => one.deviceId === 'laptop')
  const vaultKey = Buffer.from(w.kept()!.privateKey, 'base64')

  assert.equal(own.length, 1)
  assert.ok(
    endorsementMatches(vaultKey, own[0].mac, {
      userId: USER,
      deviceId: 'laptop',
      devicePublicKey: me.publicKey,
    }),
  )
})

test('a failed pass after a create or an unlock leaves both done, and the next status read takes it again', async () => {
  const me = device('laptop')
  const joining = world({ me, record: await recordFor('café na varanda às sete') })
  const creating = world({ me })
  const failures = [buildAtlasError('Another change', 'vault_busy'), new Error('fetch failed')]

  for (const failure of failures)
    for (const [w, act] of [
      [joining, (s: Service) => s.unlock('café na varanda às sete')],
      [creating, (s: Service) => s.create('password', 'café na varanda às sete')],
    ] as const) {
      let passes = 0
      const service = vaultPassword({
        ...w.deps,
        sync: async () => {
          passes++
          if (passes === 1) throw failure

          return { healed: 0, wrapped: 0 }
        },
      })

      await act(service)
      assert.ok(w.kept())
      if (w === creating) continue
      assert.equal((await service.status()).unlockedHere, true)
      await new Promise((resolve) => setImmediate(resolve))
      assert.equal(passes, 2)
      await service.status()
      assert.equal(passes, 2)
    }
})

test('a key that does not match, or another account, still stops the pass out loud', async () => {
  const me = device('laptop')
  const w = world({ me, record: await recordFor('café na varanda às sete') })
  const listed = await w.deps.devices!()
  let reads = 0
  const swapped = vaultPassword({
    ...w.deps,
    devices: async () =>
      ++reads === 1 ? listed : listed.map((one) => ({ ...one, publicKey: b64(randomBytes(32)) })),
  })

  await assert.rejects(swapped.unlock('café na varanda às sete'), /does not match/)
  const left = vaultPassword({
    ...w.deps,
    sync: async () => {
      throw new AccountChangedError()
    },
  })

  await assert.rejects(left.unlock('café na varanda às sete'), AccountChangedError)
})

test('a password the server saved is kept when its answer is lost', async () => {
  const me = device('laptop')
  const old = generateDeviceKey()
  const before = await recordFor('café na varanda às sete', old)
  const lost = new Error('Mexerica backend request failed: fetch failed (trace 0a1b2c3d…)')
  const make = (
    then: 'saved' | 'not saved' | 'another device' | 'offline',
    error: Error = lost,
  ) => {
    const w = world({ me, record: before })

    w.keep({ publicKey: before.publicKey, privateKey: b64(old.privateKey) })
    let now: PasswordRecord | null = before
    let tried = false
    const service = vaultPassword({
      ...w.deps,
      api: {
        ...w.deps.api!,
        record: async () => {
          if (tried && then === 'offline') throw new Error('offline')

          return now
        },
        put: async (write) => {
          tried = true
          const { password } = await w.deps.api!.put(write)

          if (then === 'saved') now = password
          if (then === 'another device') now = { ...password, sealed: before.sealed }
          throw error
        },
      },
    })

    return { w, service }
  }

  // Also when the request went out twice and the second one found the first already saved.
  for (const error of [lost, buildAtlasError('Another change', 'vault_password_changed')]) {
    const { w, service } = make('saved', error)

    await service.create('password', OTHER, true)
    const put = w.calls.find((c) => c.name === 'put')!.args[0] as PasswordRecord

    assert.equal(w.calls.filter((c) => c.name === 'put').length, 1)
    assert.equal(w.kept()?.publicKey, put.publicKey)
    assert.notEqual(put.publicKey, before.publicKey)
    assert.equal((await service.status()).unlockedHere, true)
  }
  for (const then of ['not saved', 'another device', 'offline'] as const) {
    const { w, service } = make(then)

    await assert.rejects(service.create('password', OTHER, true), (error) => error === lost)
    assert.equal(w.kept()?.publicKey, before.publicKey)
  }
  // Another account's record is never read in place of this one's.
  const gone = make('saved', new AccountChangedError())

  await assert.rejects(gone.service.create('password', OTHER, true), AccountChangedError)
  assert.equal(gone.w.kept()?.publicKey, before.publicKey)
})
