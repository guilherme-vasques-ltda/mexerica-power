import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, mock, test } from 'node:test'

import { buildAtlasError } from '../../atlas/error.ts'
import { fingerprint, generateDeviceKey, open, seal, unwrap, wrap } from '../../vault/crypto.ts'

type Device = {
  id: string
  name: string
  publicKey: string
  state: 'pending' | 'enrolled'
  computer?: boolean
  computerLink?: { userId: string; deviceId: string }
}
type Item = { ciphertext: string; keys: { deviceId: string; wrapped: string }[]; updatedAt: string }
type Sealed = Record<string, unknown> & { id: string; version: number; keyId: string }

const TEAM = 't1'
const PROJECT = '00000000-0000-4000-8000-0000000000aa'
const base = `/teams/${TEAM}/mexerica-projects`
const backend = {
  devices: [] as Device[],
  items: new Map<string, Item>(),
  epoch: null as string | null,
  notes: new Map<string, Sealed>(),
  /** Refuse the next sealed write once, as a rotation on another device would. */
  moveKeyOnce: false,
  /** Drop the next note update, as a closed app or a lost network would. */
  failPatch: false,
  /** Drop the next move of the epoch, between the keyring write and the move. */
  failEpochPut: false,
  calls: [] as string[],
}
let clock = 0
const refuse = (code: string) => {
  throw buildAtlasError(code, code)
}

function route(method: string, url: string, body: Record<string, unknown>) {
  const { pathname, searchParams } = new URL(url, 'http://backend')

  if (pathname === '/vault/devices') return { devices: backend.devices }
  if (pathname.startsWith('/vault/devices/') && method === 'DELETE') {
    backend.devices = backend.devices.filter((d) => !pathname.endsWith(d.id))

    return undefined
  }
  if (pathname === '/vault/items')
    return {
      items: [...backend.items].map(([name, item]) => ({
        name,
        updatedAt: item.updatedAt,
        deviceIds: item.keys.map((k) => k.deviceId),
      })),
    }
  if (pathname.startsWith('/vault/items/')) {
    const name = pathname.slice('/vault/items/'.length)
    const found = backend.items.get(name)

    if (method === 'GET') return found ? { item: found } : refuse('not_found')
    if ((found?.updatedAt ?? null) !== body.updatedAt) refuse('vault_item_changed')
    backend.items.set(name, {
      ciphertext: body.ciphertext as string,
      keys: body.keys as Item['keys'],
      updatedAt: String(++clock),
    })

    return {}
  }
  if (pathname === `${base}/notes/key` && method === 'GET') {
    const entries: Record<string, number> = {}

    for (const n of backend.notes.values()) entries[n.keyId] = (entries[n.keyId] ?? 0) + 1

    return { keyId: backend.epoch, entries }
  }
  if (pathname === `${base}/notes/key`) {
    if (backend.failEpochPut) {
      backend.failEpochPut = false
      throw new Error('network')
    }
    if (backend.epoch !== body.from) refuse('note_key_changed')
    backend.epoch = body.to as string

    return {}
  }
  if (pathname === `${base}/notes/sealed` && method === 'DELETE') {
    const keyId = searchParams.get('keyId')

    if (keyId === backend.epoch) refuse('note_key_current')
    for (const [id, n] of backend.notes) if (n.keyId === keyId) backend.notes.delete(id)

    return { deleted: 0 }
  }
  if (pathname === `${base}/notes/sealed`)
    return {
      items: [...backend.notes.values()].filter(
        (n) => !searchParams.get('projectId') || n.projectId === searchParams.get('projectId'),
      ),
    }
  if (backend.moveKeyOnce) {
    backend.moveKeyOnce = false
    refuse('note_key_changed')
  }
  if (body.keyId !== undefined && body.keyId !== backend.epoch) refuse('note_key_changed')
  if (backend.failPatch && method === 'PATCH') {
    backend.failPatch = false
    throw new Error('network')
  }
  if (method === 'POST') {
    const id = body.id as string
    const row = { ...body, id, projectId: pathname.split('/')[4], version: 1, updatedAt: 'now' }

    backend.notes.set(id, row as unknown as Sealed)

    return { item: row }
  }
  const id = pathname.split('/').pop() as string
  const row = backend.notes.get(id)

  if (!row) return refuse('not_found')
  if (method === 'DELETE') return backend.notes.delete(id) && undefined
  if (row.version !== body.version) refuse('conflict')
  const { version: _seen, ...rest } = body

  backend.notes.set(id, { ...row, ...rest, version: row.version + 1 } as Sealed)

  return { item: backend.notes.get(id) }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'private-notes-test-'))
const keychain = new Map<string, string>()

mock.module('../../account-request.ts', {
  namedExports: { signedIn: async () => ({ api: 'http://backend', userId: 'u1', token: 't' }) },
})
mock.module('../../atlas/client.ts', {
  namedExports: {
    call: async (method: string, url: string, body?: Record<string, unknown>) => {
      backend.calls.push(`${method} ${url}`)

      return route(method, url, body ?? {})
    },
  },
})
mock.module('../../auth/token-store.ts', {
  namedExports: {
    secureStorageEnabled: () => true,
    keychainFor: () => ({
      get: async (k: string) => keychain.get(k) ?? null,
      set: async (k: string, v: string) => keychain.set(k, v),
      delete: async (k: string) => keychain.delete(k),
    }),
  },
})
mock.module('../../cli-config-path.ts', {
  namedExports: { DESKTOP_CONFIG_PATH: path.join(dir, 'desktop.yaml') },
})

const notes = await import('./private-notes.ts')
const { keyringName } = await import('./keyring.ts')

function addDevice(extra: Partial<Device> = {}) {
  const key = generateDeviceKey()
  const device: Device = {
    id: randomUUID(),
    name: 'device',
    publicKey: key.publicKey.toString('base64'),
    state: 'enrolled',
    ...extra,
  }

  backend.devices.push(device)

  return { device, privateKey: key.privateKey }
}

let self: ReturnType<typeof addDevice>

beforeEach(() => {
  Object.assign(backend, {
    devices: [],
    epoch: null,
    moveKeyOnce: false,
    failPatch: false,
    failEpochPut: false,
    calls: [],
  })
  backend.items.clear()
  backend.notes.clear()
  keychain.clear()
  fs.rmSync(path.join(dir, 'project-notes-u1.yaml'), { force: true })
  self = addDevice({ name: 'this' })
  keychain.set(
    'u1@http://backend',
    JSON.stringify({ deviceId: self.device.id, privateKey: self.privateKey.toString('base64') }),
  )
})

const wrappedFor = () => backend.items.get(keyringName(TEAM))?.keys.map((k) => k.deviceId) ?? []

test('a private note round-trips, and the server only ever holds ciphertext', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'decision', text: 'Usar Postgres 17.' })
  const [row] = [...backend.notes.values()]

  assert.ok(row)
  assert.equal(JSON.stringify(row).includes('Postgres'), false)
  assert.equal(row.keyId, backend.epoch)
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['Usar Postgres 17.'],
  )
  await notes.editPrivate(TEAM, PROJECT, row.id, 1, { kind: 'note', text: 'Usar Postgres 18.' })
  assert.deepEqual(
    (await notes.listPrivate(TEAM, PROJECT)).items.map((n) => [n.kind, n.text, n.version]),
    [['note', 'Usar Postgres 18.', 2]],
  )
})

test('C1: the key is wrapped only for this device and personal devices the person compared', async () => {
  const phone = addDevice({ name: 'phone' })
  const computer = addDevice({ computer: true })
  const desktopLink = addDevice({
    computerLink: { userId: 'u1', deviceId: 'pc' },
  })
  const someoneElsesLink = addDevice({ computerLink: { userId: 'u2', deviceId: 'pc' } })

  addDevice({ state: 'pending' })
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'privado' })
  assert.deepEqual(wrappedFor(), [self.device.id])

  const listed = (await notes.privateDevices(TEAM)).map((d) => d.id).sort()

  assert.deepEqual(listed, [self.device.id, phone.device.id, desktopLink.device.id].sort())
  assert.ok(!listed.includes(computer.device.id) && !listed.includes(someoneElsesLink.device.id))
  const print = fingerprint(Buffer.from(phone.device.publicKey, 'base64'))

  // A key swapped in after the person compared is refused.
  const swapped = generateDeviceKey().publicKey.toString('base64')
  const real = phone.device.publicKey

  phone.device.publicKey = swapped
  await assert.rejects(notes.trustPrivateDevice(TEAM, phone.device.id, print))
  assert.deepEqual(wrappedFor(), [self.device.id])
  phone.device.publicKey = real
  await notes.trustPrivateDevice(TEAM, phone.device.id, print)
  assert.deepEqual(wrappedFor().sort(), [self.device.id, phone.device.id].sort())

  // The phone opens the same keyring with its own key.
  const name = keyringName(TEAM)
  const item = backend.items.get(name) as Item
  const wrapped = item.keys.find((k) => k.deviceId === phone.device.id)?.wrapped as string
  const ring = JSON.parse(
    open(unwrap(wrapped, name, phone.privateKey), name, item.ciphertext).toString(),
  )

  assert.equal(ring.current, backend.epoch)
})

test('C1: nothing is wrapped when the server lists this device with another key', async () => {
  self.device.publicKey = generateDeviceKey().publicKey.toString('base64')
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'privado' }))
  assert.equal(backend.items.size, 0)
  assert.equal(backend.notes.size, 0)
})

test('a note the server moved, relabelled or replayed reads as unreadable', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  const [a, b] = [...backend.notes.values()]

  assert.ok(a && b)
  backend.notes.set(a.id, { ...a, kind: 'decision' })
  backend.notes.set(b.id, { ...b, ciphertext: a.ciphertext, nonce: a.nonce })
  const texts = (await notes.listPrivate(TEAM, PROJECT)).items.map((n) => n.text)

  assert.deepEqual(texts, [null, null])
})

test('an older version than this app saw is flagged as a rollback', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'v1' })
  const [first] = [...backend.notes.values()]

  assert.ok(first)
  await notes.editPrivate(TEAM, PROJECT, first.id, 1, { kind: 'note', text: 'v2' })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).rolledBack, false)
  backend.notes.set(first.id, first)
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).rolledBack, true)
})

test('a write refused because the key moved is sealed again and retried once', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  backend.moveKeyOnce = true
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  assert.equal(backend.notes.size, 2)
})

test('without this device in the vault, notes are listed as unreadable and writes refused', async () => {
  backend.devices = backend.devices.filter((d) => d.id !== self.device.id)
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'noDevice')
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'x' }))
})

const ringOf = (privateKey: Buffer, deviceId: string) => {
  const name = keyringName(TEAM)
  const item = backend.items.get(name) as Item
  const wrapped = item.keys.find((k) => k.deviceId === deviceId)?.wrapped as string

  return JSON.parse(open(unwrap(wrapped, name, privateKey), name, item.ciphertext).toString()) as {
    current: string
    keys: Record<string, string>
    readers: string[]
  }
}

test('C2: a reader that left the vault turns the key, and every note moves to the new one', async () => {
  const phone = addDevice({ name: 'phone' })
  const other = '00000000-0000-4000-8000-0000000000bb'

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await notes.addPrivate(TEAM, other, { kind: 'decision', text: 'dois' })
  await notes.trustPrivateDevice(
    TEAM,
    phone.device.id,
    fingerprint(Buffer.from(phone.device.publicKey, 'base64')),
  )
  const before = backend.epoch

  assert.deepEqual(
    ringOf(self.privateKey, self.device.id).readers.sort(),
    [self.device.id, phone.device.id].sort(),
  )
  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  const listed = await notes.listPrivate(TEAM, PROJECT)
  const ring = ringOf(self.privateKey, self.device.id)

  assert.notEqual(backend.epoch, before)
  assert.equal(ring.current, backend.epoch)
  assert.deepEqual(Object.keys(ring.keys), [backend.epoch])
  assert.deepEqual(ring.readers, [self.device.id])
  assert.deepEqual(wrappedFor(), [self.device.id])
  assert.ok([...backend.notes.values()].every((n) => n.keyId === backend.epoch))
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  assert.deepEqual(
    (await notes.listPrivate(TEAM, other)).items.map((n) => n.text),
    ['dois'],
  )
})

test('C2: a rotation cut short keeps the old key until no note uses it, then finishes', async () => {
  const phone = addDevice({ name: 'phone' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  await notes.trustPrivateDevice(
    TEAM,
    phone.device.id,
    fingerprint(Buffer.from(phone.device.publicKey, 'base64')),
  )
  const old = backend.epoch as string

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  backend.failPatch = true
  await notes.listPrivate(TEAM, PROJECT)
  assert.notEqual(backend.epoch, old)
  assert.ok(old in ringOf(self.privateKey, self.device.id).keys)
  assert.ok([...backend.notes.values()].some((n) => n.keyId === old))

  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.deepEqual(listed.items.map((n) => n.text).sort(), ['dois', 'um'])
  assert.ok([...backend.notes.values()].every((n) => n.keyId === backend.epoch))
  assert.deepEqual(Object.keys(ringOf(self.privateKey, self.device.id).keys), [backend.epoch])
})

const trust = (d: Device) =>
  notes.trustPrivateDevice(TEAM, d.id, fingerprint(Buffer.from(d.publicKey, 'base64')))

test('C2: a rotation cut between the keyring and the epoch is finished on the next read', async () => {
  const phone = addDevice({ name: 'phone' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  const old = backend.epoch as string

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  backend.failEpochPut = true
  await notes.listPrivate(TEAM, PROJECT)
  const ring = ringOf(self.privateKey, self.device.id)

  assert.equal(backend.epoch, old)
  assert.notEqual(ring.current, old)
  assert.deepEqual(wrappedFor(), [self.device.id])

  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(backend.epoch, ring.current)
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  assert.ok([...backend.notes.values()].every((n) => n.keyId === ring.current))
  assert.deepEqual(Object.keys(ringOf(self.privateKey, self.device.id).keys), [ring.current])
})

test('C2: a new note is never sealed with a key a departed device holds', async () => {
  const phone = addDevice({ name: 'phone' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  const old = backend.epoch

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  assert.notEqual(backend.epoch, old)
  assert.ok([...backend.notes.values()].every((n) => n.keyId === backend.epoch))
})

test('C2: letting one more device read keeps a departed reader until a rotation', async () => {
  const phone = addDevice({ name: 'phone' })
  const tablet = addDevice({ name: 'tablet' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  const old = backend.epoch

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  await trust(tablet.device)
  assert.ok(ringOf(self.privateKey, self.device.id).readers.includes(phone.device.id))
  await notes.listPrivate(TEAM, PROJECT)
  assert.notEqual(backend.epoch, old)
  assert.deepEqual(
    ringOf(self.privateKey, self.device.id).readers.sort(),
    [self.device.id, tablet.device.id].sort(),
  )
})

/** This device without its kept copy of the keyring, as one that never wrote it. */
const dropKeptCopy = () => {
  for (const key of [...keychain.keys()]) if (key.includes('#project-notes')) keychain.delete(key)
}

test('without a kept copy, a keyring that lost a key this app saw is refused, and nothing is sealed with it', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  dropKeptCopy()
  const name = keyringName(TEAM)
  const swappedKey = generateDeviceKey().privateKey
  const forged = {
    current: 'forged-key-01',
    keys: { 'forged-key-01': swappedKey.toString('base64') },
  }
  const itemKey = randomBytes(32)

  // The server, with only public keys, wraps a keyring of its own for this device.
  backend.items.set(name, {
    ciphertext: seal(itemKey, name, Buffer.from(JSON.stringify(forged))),
    keys: [
      {
        deviceId: self.device.id,
        wrapped: wrap(itemKey, name, Buffer.from(self.device.publicKey, 'base64')),
      },
    ],
    updatedAt: 'forged',
  })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'changed')
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' }))
  // With the epoch moved to its key too, it reads as a start over elsewhere: still nothing is
  // sealed until the person matches a code that no device of theirs shows.
  backend.epoch = 'forged-key-01'
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'restarted')
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' }))
  assert.equal(backend.notes.size, 1)
})

test('the keyring stays out of the generic vault: not listed, read, shared or deleted there', async () => {
  const vault = await import('../../vault/vault.ts')

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  const name = keyringName(TEAM)

  assert.deepEqual(
    (await vault.items()).map((i) => i.name),
    [],
  )
  await assert.rejects(vault.getItem(name))
  await assert.rejects(vault.shareItem(name, [self.device.id], 'x'))
  await assert.rejects(vault.deleteItem(name))
  await assert.rejects(vault.setItem(name, 'x', [self.device.id], null))
  assert.ok(backend.items.has(name))
})

test('C2: a rotation retires the old key with its check, and the keyring still reads as ours', async () => {
  const phone = addDevice({ name: 'phone' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  const old = backend.epoch as string

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  await notes.listPrivate(TEAM, PROJECT)
  const ring = ringOf(self.privateKey, self.device.id) as ReturnType<typeof ringOf> & {
    retired: Record<string, string>
  }

  assert.ok(!(old in ring.keys))
  assert.equal(typeof ring.retired[old], 'string')
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
})

/** What the server could hand a device it never talked to: a keyring of its own, wrapped for it. */
function forgeKeyring(publicKey: string) {
  const name = keyringName(TEAM)
  const forged = {
    current: 'forged-key-01',
    keys: { 'forged-key-01': randomBytes(32).toString('base64') },
  }
  const itemKey = randomBytes(32)

  backend.items.set(name, {
    ciphertext: seal(itemKey, name, Buffer.from(JSON.stringify(forged))),
    keys: [
      { deviceId: self.device.id, wrapped: wrap(itemKey, name, Buffer.from(publicKey, 'base64')) },
    ],
    updatedAt: 'forged',
  })
  backend.epoch = 'forged-key-01'

  return forged
}

test('first contact: a keyring this device never saw waits for the person to compare its code', async () => {
  forgeKeyring(self.device.publicKey)
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'unverified')
  assert.match(listed.code ?? '', /^[0-9A-F]{4}(-[0-9A-F]{4}){4}$/)
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'segredo' }))
  assert.equal(backend.notes.size, 0)
  // A code other than the one shown trusts nothing.
  await assert.rejects(
    notes.privateOperation(TEAM, { kind: 'confirmPrivateKey', code: '0000-0000-0000-0000-0000' }),
  )
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'unverified')
})

test('first contact: the code matches the one a device that holds the key shows, and then it reads', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  const shown = (await notes.listPrivate(TEAM, PROJECT)).code as string

  // The same keyring on a device with no history yet: it shows the same code.
  fs.rmSync(path.join(dir, 'project-notes-u1.yaml'), { force: true })
  const fresh = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(fresh.key, 'unverified')
  assert.equal(fresh.code, shown)
  await notes.privateOperation(TEAM, { kind: 'confirmPrivateKey', code: shown })
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  // The server's own keyring shows a different code: the person would see they differ.
  forgeKeyring(self.device.publicKey)
  fs.rmSync(path.join(dir, 'project-notes-u1.yaml'), { force: true })
  assert.notEqual((await notes.listPrivate(TEAM, PROJECT)).code, shown)
})

test('without a kept copy, a corrupt keyring falls into the refusal, as unreadable bytes or as text that is not one', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  dropKeptCopy()
  const name = keyringName(TEAM)
  const item = backend.items.get(name) as Item
  const itemKey = unwrap(item.keys[0]?.wrapped as string, name, self.privateKey)

  backend.items.set(name, { ...item, ciphertext: seal(itemKey, name, Buffer.from('{not json')) })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'changed')
  backend.items.set(name, { ...item, ciphertext: randomBytes(64).toString('base64') })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'changed')
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' }))
  assert.equal(backend.notes.size, 1)
})

test('saves at the same time keep every record', async () => {
  const { localState } = await import('./local-state.ts')
  const [a, b] = await Promise.all([localState(), localState()])

  await Promise.all([
    a.save({ seen: { 't1:a': 2 }, keys: { t1: { k1: 'c1' } } }),
    b.save({ seen: { 't1:b': 3 }, keys: { t1: { k2: 'c2' } }, trusted: ['F1'] }),
    a.save({ seen: { 't1:a': 1 } }),
  ])
  const after = await localState()

  assert.deepEqual(after.seen, { 't1:a': 2, 't1:b': 3 })
  assert.deepEqual(after.keys, { t1: { k1: 'c1', k2: 'c2' } })
  assert.deepEqual([...after.trusted], ['F1'])
})

test('one look at the vault devices per operation', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  backend.calls = []
  await notes.listPrivate(TEAM, PROJECT)
  assert.equal(backend.calls.filter((c) => c === 'GET /vault/devices').length, 1)
  backend.calls = []
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  assert.equal(backend.calls.filter((c) => c === 'GET /vault/devices').length, 1)
})

test('a keyring another client overwrote is written back from the copy this device kept', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  const name = keyringName(TEAM)
  const before = ringOf(self.privateKey, self.device.id)
  const item = backend.items.get(name) as Item
  const itemKey = randomBytes(32)

  // A generic vault client saves some other value under the keyring's name, wrapped for this device.
  backend.items.set(name, {
    ciphertext: seal(itemKey, name, Buffer.from('typed over by mistake')),
    keys: [
      {
        deviceId: self.device.id,
        wrapped: wrap(itemKey, name, Buffer.from(self.device.publicKey, 'base64')),
      },
    ],
    updatedAt: 'overwritten',
  })
  assert.notEqual(backend.items.get(name)?.ciphertext, item.ciphertext)
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  const after = ringOf(self.privateKey, self.device.id)

  assert.equal(after.current, before.current)
  assert.deepEqual(after.keys, before.keys)
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  assert.equal(backend.notes.size, 2)
})

test('a keyring another client removed is written back too', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  const before = ringOf(self.privateKey, self.device.id)

  backend.items.delete(keyringName(TEAM))
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  assert.deepEqual(ringOf(self.privateKey, self.device.id).keys, before.keys)
})

test('C2 after an overwrite: a reader left, the keyring was overwritten, and the write-back still rotates', async () => {
  const phone = addDevice({ name: 'phone' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  const old = backend.epoch
  const name = keyringName(TEAM)
  const itemKey = randomBytes(32)

  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  backend.items.set(name, {
    ciphertext: seal(itemKey, name, Buffer.from('typed over by mistake')),
    keys: [
      {
        deviceId: self.device.id,
        wrapped: wrap(itemKey, name, Buffer.from(self.device.publicKey, 'base64')),
      },
    ],
    updatedAt: 'overwritten',
  })
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  assert.notEqual(backend.epoch, old)
  assert.deepEqual(ringOf(self.privateKey, self.device.id).readers, [self.device.id])
  assert.deepEqual(wrappedFor(), [self.device.id])
  assert.ok([...backend.notes.values()].every((n) => n.keyId === backend.epoch))
})

test('removing this device from the vault also removes the notes keys it kept', async () => {
  const vault = await import('../../vault/vault.ts')

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  assert.ok([...keychain.keys()].some((k) => k.includes('#project-notes')))
  await vault.removeDevice(self.device.id)
  assert.ok(![...keychain.keys()].some((k) => k.includes('#project-notes')))
})

test('starting over: a new key, the unreadable old notes deleted, and new notes read again', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  const old = backend.epoch
  const name = keyringName(TEAM)
  const itemKey = randomBytes(32)

  // Every device that held the key is gone: what is left cannot be opened here.
  dropKeptCopy()
  backend.items.set(name, {
    ciphertext: randomBytes(64).toString('base64'),
    keys: [
      {
        deviceId: self.device.id,
        wrapped: wrap(itemKey, name, Buffer.from(self.device.publicKey, 'base64')),
      },
    ],
    updatedAt: 'lost',
  })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'changed')
  await notes.privateOperation(TEAM, { kind: 'startPrivateOver' })
  assert.notEqual(backend.epoch, old)
  assert.equal(backend.notes.size, 0)
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'ready')
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'novo' })
  assert.deepEqual(
    (await notes.listPrivate(TEAM, PROJECT)).items.map((n) => n.text),
    ['novo'],
  )
})

const localFile = path.join(dir, 'project-notes-u1.yaml')

/** Everything one device keeps here: its vault key, its kept keyrings and its local record. */
function deviceState() {
  return {
    keychain: [...keychain],
    local: fs.existsSync(localFile) ? fs.readFileSync(localFile, 'utf-8') : null,
    self,
  }
}

function becomeDevice(state: ReturnType<typeof deviceState>) {
  keychain.clear()
  for (const [k, v] of state.keychain) keychain.set(k, v)
  if (state.local === null) fs.rmSync(localFile, { force: true })
  else fs.writeFileSync(localFile, state.local)
  self = state.self
}

test('started over on another device: this one asks to compare, and never writes its old key back', async () => {
  const b = addDevice({ name: 'new laptop' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'antiga' })
  await trust(b.device)
  const a = deviceState()

  // The new laptop, which already trusts the old one, starts over instead of comparing codes.
  becomeDevice({
    keychain: [
      [
        'u1@http://backend',
        JSON.stringify({ deviceId: b.device.id, privateKey: b.privateKey.toString('base64') }),
      ],
    ],
    local: null,
    self: b,
  })
  await trust(a.self.device)
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'unverified')
  await notes.privateOperation(TEAM, { kind: 'startPrivateOver' })
  const bCode = (await notes.listPrivate(TEAM, PROJECT)).code as string
  const bState = deviceState()
  const restarted = backend.items.get(keyringName(TEAM))?.ciphertext

  // The old laptop reads twice: it never writes its old key back over the new keyring.
  becomeDevice(a)
  for (const _ of [1, 2]) {
    const seen = await notes.listPrivate(TEAM, PROJECT)

    assert.equal(seen.key, 'restarted')
    assert.equal(seen.code, bCode)
    assert.equal(backend.items.get(keyringName(TEAM))?.ciphertext, restarted)
  }
  await assert.rejects(notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'x' }))
  // Once the person compares the code, the old laptop follows the new key.
  await notes.privateOperation(TEAM, { kind: 'confirmPrivateKey', code: bCode })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'ready')
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'nova' })
  becomeDevice(bState)
  const onB = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(onB.key, 'ready')
  assert.deepEqual(
    onB.items.map((n) => n.text),
    ['nova'],
  )
})

test('a forged start over accepted without comparing still loses nothing on this device', async () => {
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'antiga' })
  const original = backend.epoch as string
  const forged = forgeKeyring(self.device.publicKey)
  const seen = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(seen.key, 'restarted')
  // The person clicks "Same code" without comparing it with any device.
  await notes.privateOperation(TEAM, { kind: 'confirmPrivateKey', code: seen.code as string })
  const after = await notes.listPrivate(TEAM, PROJECT)

  assert.equal(after.key, 'ready')
  assert.deepEqual(
    after.items.map((n) => n.text),
    ['antiga'],
  )
  const kept = JSON.parse(
    [...keychain].find(([k]) => k.includes('#project-notes'))?.[1] ?? '{}',
  ) as Record<string, { current: string; archived?: Record<string, string> }>

  assert.equal(kept[TEAM]?.current, forged.current)
  assert.ok(kept[TEAM]?.archived?.[original])
})

test('C2 twice: a key retired by the first rotation stays answered for after the second', async () => {
  const phone = addDevice({ name: 'phone' })
  const tablet = addDevice({ name: 'tablet' })

  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'um' })
  await trust(phone.device)
  await trust(tablet.device)
  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  await notes.listPrivate(TEAM, PROJECT)
  const first = backend.epoch

  backend.devices = backend.devices.filter((d) => d.id !== tablet.device.id)
  const listed = await notes.listPrivate(TEAM, PROJECT)

  assert.notEqual(backend.epoch, first)
  assert.equal(listed.key, 'ready')
  assert.deepEqual(
    listed.items.map((n) => n.text),
    ['um'],
  )
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'ready')
  await notes.addPrivate(TEAM, PROJECT, { kind: 'note', text: 'dois' })
  // And with the keyring overwritten, the kept copy still answers for the first retired key.
  const name = keyringName(TEAM)
  const itemKey = randomBytes(32)

  backend.items.set(name, {
    ciphertext: seal(itemKey, name, Buffer.from('typed over by mistake')),
    keys: [
      {
        deviceId: self.device.id,
        wrapped: wrap(itemKey, name, Buffer.from(self.device.publicKey, 'base64')),
      },
    ],
    updatedAt: 'overwritten',
  })
  assert.equal((await notes.listPrivate(TEAM, PROJECT)).key, 'ready')
})
