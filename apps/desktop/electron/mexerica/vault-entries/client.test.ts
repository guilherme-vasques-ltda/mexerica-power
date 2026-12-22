import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beforeEach, mock, test } from 'node:test'

import { generateDeviceKey } from '../../vault/crypto.ts'
import { pairOf, splitByTrust } from '../vault-trust.ts'

import { openPart, sealPart, unwrapEntryKey, wrapEntryKey } from './seal.ts'

type Key = { deviceId: string; wrapped: string }
type Stored = {
  id: string
  revision: number
  summary: string
  body: string
  keys: Key[]
  rekey?: boolean
  updatedAt: string
}

mock.module('../../account-request.ts', {
  namedExports: { signedIn: async () => ({ userId: 'u1' }) },
})
mock.module('../../atlas/client.ts', { namedExports: { call: async () => null } })
mock.module('../../vault/vault.ts', {
  namedExports: {
    devices: async () => [],
    enrolledKey: async () => null,
    fail: (message: string) => Object.assign(new Error(message), { code: 'vault_desktop' }),
  },
})

const { createEntryClient, InvalidEntry } = await import('./client.ts')

// The server's /mexerica-vault routes, in memory, as the backend's store answers.
const server = {
  entries: new Map<string, Stored>(),
  calls: [] as string[],
  capabilities: {} as object,
}
const statusError = (status: number) => Object.assign(new Error(String(status)), { status })

async function route(method: string, url: string, body?: Record<string, unknown>) {
  server.calls.push(`${method} ${url}`)
  const { pathname, searchParams } = new URL(url, 'http://backend')
  const id = decodeURIComponent(pathname.split('/')[3] ?? '')

  if (pathname.endsWith('/capabilities')) return server.capabilities
  if (pathname === '/mexerica-vault/entries')
    return { entries: [...server.entries.values()].map(({ body: _b, ...listed }) => listed) }
  const found = server.entries.get(id)

  if (method === 'GET') {
    if (!found) throw statusError(404)

    return { entry: found }
  }
  if (method === 'PUT') {
    if ((found?.revision ?? null) !== body!.revision) throw statusError(409)
    const entry = {
      id,
      revision: (found?.revision ?? 0) + 1,
      summary: body!.summary as string,
      body: body!.body as string,
      keys: body!.keys as Key[],
      rekey: false,
      updatedAt: 'now',
    }

    server.entries.set(id, entry)

    return { entry }
  }
  if (method === 'DELETE') {
    if (found?.revision !== Number(searchParams.get('revision'))) throw statusError(409)
    server.entries.delete(id)

    return {}
  }
  throw statusError(405)
}

const laptop = { id: randomUUID(), ...generateDeviceKey() }
const phone = { id: randomUUID(), ...generateDeviceKey() }
const pending = { id: randomUUID(), ...generateDeviceKey() }
const remote = (d: typeof laptop, state: 'enrolled' | 'pending' = 'enrolled') => ({
  id: d.id,
  name: 'd',
  publicKey: d.publicKey.toString('base64'),
  state,
})
// This device's record of the devices the person confirmed on it, in memory (MEP-658).
const trust = { prints: new Set<string>(), waiting: [] as string[] }
const confirmed = async <D extends { id: string; publicKey: string }>(
  listed: D[],
  own: { deviceId: string; privateKey: Buffer },
  ref: string,
) => {
  const { to, left } = splitByTrust(listed, own, trust.prints)

  for (const device of left) trust.waiting.push(`${device.id} ${ref}`)

  return to
}
const clientAs = (me: typeof laptop, userId = 'u1') =>
  createEntryClient({
    call: route as never,
    confirmed,
    userId: async () => userId,
    devices: async () => [remote(laptop), remote(phone), remote(pending, 'pending')],
    mine: async () => ({ deviceId: me.id, privateKey: me.privateKey }),
    today: () => '2026-12-13',
    newId: () => '123e4567-e89b-42d3-a456-426614174000',
  })

const bank = {
  v: 2,
  type: 'site',
  title: 'Banco X',
  alias: 'Banco X',
  fields: { site: 'https://banco.example/login', login: 'maria', password: 'pw-1' },
}

beforeEach(() => {
  trust.prints = new Set([laptop, phone].map((d) => pairOf(remote(d))))
  trust.waiting = []
  server.entries.clear()
  server.calls = []
  server.capabilities = {}
})

test('an entry round-trips, normalised, and the server holds only ciphertext', async () => {
  const client = clientAs(laptop)
  const saved = await client.save(bank)

  assert.deepEqual(saved, { id: '123e4567-e89b-42d3-a456-426614174000', revision: 1 })
  const stored = JSON.stringify([...server.entries.values()])

  for (const plain of ['Banco X', 'banco.example', 'maria', 'pw-1', 'site'])
    assert.ok(!stored.includes(plain), plain)
  const read = await client.read(saved.id)

  assert.equal(read.revision, 1)
  assert.equal(read.entry.fields.site, 'https://banco.example')
  assert.deepEqual(read.deviceIds, [laptop.id])
  assert.deepEqual(await client.list(), [
    {
      id: saved.id,
      revision: 1,
      updatedAt: 'now',
      deviceIds: [laptop.id],
      rekey: false,
      shown: { type: 'site', title: 'Banco X' },
    },
  ])
})

test('every summary has the same size, whatever the title', async () => {
  let n = 0
  const sizes = new Set<number>()

  for (const title of ['A', 'Portal de fornecedores e parceiros internacionais', '🔐'.repeat(80)]) {
    const id = `123e4567-e89b-42d3-a456-42661417400${n++}`

    await createEntryClient({ ...clientDeps(), newId: () => id }).save({ ...bank, title })
    sizes.add(server.entries.get(id)!.summary.length)
  }
  assert.equal(sizes.size, 1)
})

function clientDeps() {
  return {
    call: route as never,
    userId: async () => 'u1',
    devices: async () => [remote(laptop)],
    confirmed,
    mine: async () => ({ deviceId: laptop.id, privateKey: laptop.privateKey }),
    today: () => '2026-12-13',
  }
}

test('a key goes to this device and the enrolled ones asked for, never a pending one', async () => {
  const saved = await clientAs(laptop).save(bank, { deviceIds: [phone.id, pending.id] })

  assert.deepEqual(
    server.entries.get(saved.id)!.keys.map((key) => key.deviceId),
    [laptop.id, phone.id],
  )
  assert.equal((await clientAs(phone).read(saved.id)).entry.title, 'Banco X')
})

test('a device it is not shared with lists it as unavailable and cannot read it', async () => {
  const saved = await clientAs(laptop).save(bank)
  const other = clientAs(phone)

  assert.equal((await other.list())[0]!.shown, null)
  await assert.rejects(other.read(saved.id), /not shared with this device/)
})

test('a blob moved to another entry, person or revision does not open', async () => {
  const saved = await clientAs(laptop).save(bank)
  const stored = server.entries.get(saved.id)!
  const key = unwrapEntryKey(
    stored.keys[0]!.wrapped,
    { userId: 'u1', id: saved.id },
    laptop.privateKey,
  )
  const bound = { userId: 'u1', id: saved.id }

  assert.ok(openPart(key, 'body', bound, 1, stored.body))
  assert.throws(() => openPart(key, 'body', { userId: 'u1', id: randomUUID() }, 1, stored.body))
  assert.throws(() => openPart(key, 'body', { userId: 'u2', id: saved.id }, 1, stored.body))
  assert.throws(() => openPart(key, 'body', bound, 2, stored.body))
  // The summary's key is not the body's.
  assert.throws(() => openPart(key, 'summary', bound, 1, stored.body))
  // Nor does the key unwrap for another entry or person.
  assert.throws(() =>
    unwrapEntryKey(stored.keys[0]!.wrapped, { userId: 'u1', id: randomUUID() }, laptop.privateKey),
  )
  assert.throws(() =>
    unwrapEntryKey(stored.keys[0]!.wrapped, { userId: 'u2', id: saved.id }, laptop.privateKey),
  )
  // The server serving an older revision's number with this body: refused.
  server.entries.set(saved.id, { ...stored, revision: 2 })
  await assert.rejects(clientAs(laptop).read(saved.id))
})

test('a server answering with another entry is refused', async () => {
  const client = clientAs(laptop)
  const a = await createEntryClient({
    ...clientDeps(),
    newId: () => 'aaaaaaaa-e89b-42d3-a456-426614174000',
  }).save(bank)
  const b = await createEntryClient({
    ...clientDeps(),
    newId: () => 'bbbbbbbb-e89b-42d3-a456-426614174000',
  }).save({
    ...bank,
    title: 'Banco B',
  })

  server.entries.set(a.id, { ...server.entries.get(b.id)! })
  await assert.rejects(client.read(a.id), /another entry/)
  // Even relabelled with A's id, B's blobs do not open under A.
  server.entries.set(a.id, { ...server.entries.get(b.id)!, id: a.id })
  await assert.rejects(client.read(a.id))
})

test('an id is lowercase on the wire, whatever case the caller gives', async () => {
  const upper = 'CCCCCCCC-E89B-42D3-A456-426614174000'
  const client = createEntryClient({ ...clientDeps(), newId: () => upper })
  const saved = await client.save(bank)

  assert.equal(saved.id, upper.toLowerCase())
  assert.equal((await client.read(upper)).entry.title, 'Banco X')
  await client.remove(upper, 1)
  assert.ok(server.calls.every((call) => !call.includes('CCCC')))
})

test('an invalid entry never reaches the server', async () => {
  await assert.rejects(
    clientAs(laptop).save({ ...bank, fields: { ...bank.fields, site: 'http://x.com' } }),
    (error) => {
      assert.ok(error instanceof InvalidEntry)
      assert.deepEqual(error.errors, [{ field: 'site', code: 'invalid_site' }])

      return true
    },
  )
  assert.deepEqual(server.calls, [])
})

test('an entry from a newer client is reported, never rewritten', async () => {
  const id = randomUUID()
  const bound = { userId: 'u1', id }
  const key = Buffer.alloc(32, 7)
  const newer = { v: 3, type: 'passkey', title: 'Future' }

  server.entries.set(id, {
    id,
    revision: 1,
    summary: sealPart(key, 'summary', bound, 1, Buffer.from(JSON.stringify(newer))),
    body: sealPart(key, 'body', bound, 1, Buffer.from(JSON.stringify(newer))),
    keys: [{ deviceId: laptop.id, wrapped: wrapEntryKey(key, bound, laptop.publicKey) }],
    updatedAt: 'now',
  })
  const client = clientAs(laptop)

  assert.equal((await client.list())[0]!.shown, null)
  await assert.rejects(client.read(id), /newer app/)
  assert.ok(!server.calls.some((call) => call.startsWith('PUT') || call.startsWith('DELETE')))
})

test('an edit and a delete name the revision they read', async () => {
  const client = clientAs(laptop)
  const saved = await client.save(bank)
  const edited = await client.save({ ...bank, title: 'Banco Y' }, { id: saved.id, revision: 1 })

  assert.deepEqual(edited, { id: saved.id, revision: 2 })
  await assert.rejects(client.save(bank, { id: saved.id, revision: 1 }), /409/)
  await assert.rejects(client.remove(saved.id, 1), /409/)
  await client.remove(saved.id, 2)
  assert.equal(server.entries.size, 0)
})

test('typed entries are offered only when the server announces version 2', async () => {
  const client = clientAs(laptop)

  assert.equal(await client.available(), false)
  server.capabilities = { vaultEntries: { version: 2 } }
  assert.equal(await client.available(), true)
  server.capabilities = { vaultEntries: { version: 3 } }
  assert.equal(await client.available(), false)
  server.capabilities = { vaultEntries: { version: 2 } }
  assert.equal(await client.documents(), false)
  server.capabilities = { vaultEntries: { version: 2, documents: true } }
  assert.equal(await client.documents(), true)
})

test('an entry a departed device held is sealed again under a new key, for the same devices', async () => {
  const shared = await clientAs(laptop).save(bank, { deviceIds: [phone.id] })
  const other = await createEntryClient({
    ...clientDeps(),
    newId: () => 'dddddddd-e89b-42d3-a456-426614174000',
  }).save({
    ...bank,
    title: 'Outro',
  })
  const before = server.entries.get(shared.id)!

  server.entries.set(shared.id, { ...before, rekey: true })
  const keyOf = (id: string) =>
    unwrapEntryKey(
      server.entries.get(id)!.keys[0]!.wrapped,
      { userId: 'u1', id },
      laptop.privateKey,
    )
  const oldKey = keyOf(shared.id)
  const untouched = server.entries.get(other.id)!

  assert.equal(await clientAs(laptop).rotateLeft(), 1)
  const after = server.entries.get(shared.id)!

  assert.equal(after.revision, 2)
  assert.equal(after.rekey, false)
  assert.ok(!keyOf(shared.id).equals(oldKey))
  assert.deepEqual(
    after.keys.map((key) => key.deviceId),
    [laptop.id, phone.id],
  )
  assert.equal((await clientAs(phone).read(shared.id)).entry.title, 'Banco X')
  assert.equal(server.entries.get(other.id), untouched)
  // Nothing left to rotate.
  assert.equal(await clientAs(laptop).rotateLeft(), 0)
})

test('an entry this device cannot open is left for a device that can', async () => {
  const saved = await clientAs(laptop).save(bank)

  server.entries.set(saved.id, { ...server.entries.get(saved.id)!, rekey: true })
  assert.equal(await clientAs(phone).rotateLeft(), 0)
  assert.equal(server.entries.get(saved.id)!.revision, 1)
})

test('a document write lists its file id for the server to attach; other writes list none', async () => {
  const bodies: Record<string, unknown>[] = []
  const client = createEntryClient({
    ...clientDeps(),
    call: (async (method: string, url: string, body?: Record<string, unknown>) => {
      if (method === 'PUT') bodies.push(body!)

      return route(method, url, body)
    }) as never,
  })
  const file = {
    object: '423e4567-e89b-42d3-a456-426614174000',
    name: 'rg.png',
    mime: 'image/png',
    size: 10,
    key: `${'A'.repeat(43)}=`,
  }

  await client.save({ v: 2, type: 'document', title: 'RG', fields: {}, file })
  await client.save(bank)
  assert.deepEqual(bodies[0]!.files, [file.object])
  assert.deepEqual(bodies[1]!.files, [])
  assert.ok(!JSON.stringify(bodies[0]).includes(file.key))
})

test('a new key goes only to devices confirmed here: one listed by the server alone waits', async () => {
  const stranger = generateDeviceKey()
  const swapped = generateDeviceKey()
  const extra = {
    id: randomUUID(),
    name: 'd',
    publicKey: stranger.publicKey.toString('base64'),
    state: 'enrolled' as const,
  }
  const client = createEntryClient({
    ...clientDeps(),
    // The list says the phone holds another key, and adds a device nobody confirmed here.
    devices: async () => [
      remote(laptop),
      { ...remote(phone), publicKey: swapped.publicKey.toString('base64') },
      extra,
    ],
  })
  const saved = await client.save(bank, { deviceIds: [phone.id, extra.id] })

  assert.deepEqual(
    server.entries.get(saved.id)!.keys.map((key) => key.deviceId),
    [laptop.id],
  )
  assert.deepEqual(
    trust.waiting.sort(),
    [`${extra.id} entry:${saved.id}`, `${phone.id} entry:${saved.id}`].sort(),
  )
})

test('sealing again never adds a device the server put in the entry', async () => {
  const saved = await clientAs(laptop).save(bank, { deviceIds: [phone.id] })
  const stranger = generateDeviceKey()
  const extra = {
    id: randomUUID(),
    name: 'd',
    publicKey: stranger.publicKey.toString('base64'),
    state: 'enrolled' as const,
  }
  const before = server.entries.get(saved.id)!

  server.entries.set(saved.id, {
    ...before,
    keys: [...before.keys, { deviceId: extra.id, wrapped: 'x' }],
    rekey: true,
  })
  const client = createEntryClient({
    ...clientDeps(),
    devices: async () => [remote(laptop), remote(phone), extra],
  })

  assert.equal(await client.rotateLeft(), 1)
  assert.deepEqual(
    server.entries.get(saved.id)!.keys.map((key) => key.deviceId),
    [laptop.id, phone.id],
  )
  assert.deepEqual(trust.waiting, [`${extra.id} entry:${saved.id}`])
})

test('a list that gives this device a key it does not hold is refused', async () => {
  const client = createEntryClient({
    ...clientDeps(),
    devices: async () => [
      { ...remote(laptop), publicKey: generateDeviceKey().publicKey.toString('base64') },
    ],
  })

  await assert.rejects(client.save(bank), /key it does not hold/)
  assert.equal(server.entries.size, 0)
})

test('a compared key listed under another id gets no new entry key', async () => {
  const client = createEntryClient({
    ...clientDeps(),
    devices: async () => [remote(laptop), { ...remote(phone), id: 'phone-again' }],
  })
  const saved = await client.save(bank, { deviceIds: ['phone-again'] })

  assert.deepEqual(
    server.entries.get(saved.id)!.keys.map((key) => key.deviceId),
    [laptop.id],
  )
  assert.deepEqual(trust.waiting, [`phone-again entry:${saved.id}`])
})

test('a login never carries a one-time code to the server, and stays v2 for every reader (MEP-804)', async () => {
  const client = clientAs(laptop)
  const login = {
    v: 2,
    type: 'login',
    title: 'Conta',
    fields: { username: 'ana', password: 'pw-1' },
  }
  const marker = 'otpauth://totp/MARKER?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

  for (const extra of [
    { fields: { ...login.fields, totpUri: marker } },
    { fields: { ...login.fields, totpSecret: 'GEZDGNBVGY3TQOJQ' } },
    { fields: { ...login.fields, allowedDomains: 'https://login.example.com' } },
    { totpUri: marker },
    { allowedDomains: ['https://login.example.com'] },
  ])
    await assert.rejects(client.save({ ...login, ...extra }), InvalidEntry)
  assert.deepEqual(server.calls, [])
  // The same login, saved and read back, is the v2 body every client already reads.
  const saved = await client.save(login, { deviceIds: [phone.id] })
  const read = await client.read(saved.id)

  assert.deepEqual(read.entry, login)
  assert.ok(!JSON.stringify([...server.entries.values()]).includes('MARKER'))
  // The phone, another device of the same person, opens it unchanged.
  assert.deepEqual((await clientAs(phone).read(saved.id)).entry, login)
})

test('a list for one sign-in goes out as that account only, bound to its user (MEP-804)', async () => {
  const saved = await clientAs(laptop).save(bank)
  const seen: unknown[] = []
  const account = { userId: 'u1', api: 'https://api.example', token: 't1', epoch: 3 } as never
  const client = createEntryClient({
    call: (async (method: string, url: string, body?: never, opts?: unknown) => {
      seen.push(opts)

      return route(method, url, body)
    }) as never,
    // Whoever is signed in by now is someone else: the list must not ask.
    userId: async () => 'u2',
    mine: async () => ({ deviceId: laptop.id, privateKey: laptop.privateKey }),
  })
  const listed = await client.list(account)

  assert.deepEqual(seen, [{ account }])
  assert.equal(listed[0]?.id, saved.id)
  // Opened as u1: under u2 the summary would not open.
  assert.equal(listed[0]?.shown?.title, 'Banco X')
})

test('a yes that stops holding while the keys are prepared sends no PUT (MEP-1568)', async () => {
  const declined = () => new Error('mexerica-vault-confirm-declined')
  const held = { yes: true }
  const seen: unknown[] = []
  const account = { userId: 'u1', epoch: 3 } as never
  const client = createEntryClient({
    call: (async (method: string, url: string, body?: never, opts?: unknown) => {
      if (method === 'PUT') seen.push(opts)

      return route(method, url, body)
    }) as never,
    confirmed,
    userId: async () => 'u1',
    // The device list is read while the keys are prepared: the screen locks then.
    devices: async () => {
      held.yes = false

      return [remote(laptop), remote(phone)]
    },
    mine: async () => ({ deviceId: laptop.id, privateKey: laptop.privateKey }),
    today: () => '2026-12-13',
    newId: () => '123e4567-e89b-42d3-a456-426614174000',
  })
  const ready = async () => {
    if (!held.yes) throw declined()

    return account
  }

  await assert.rejects(client.save(bank, { deviceIds: [phone.id] }, ready), /declined/)
  assert.ok(!server.calls.some((c) => c.startsWith('PUT')))
  assert.equal(server.entries.size, 0)
  held.yes = true
  const always = async () => account

  await client.save(bank, { deviceIds: [phone.id] }, always)
  assert.deepEqual(seen, [{ retry: false, account }])
})
