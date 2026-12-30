import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, mock, test } from 'node:test'

import { fingerprint, generateDeviceKey, seal, unwrap, wrap } from './crypto.ts'

type Device = {
  computer?: boolean
  id: string
  name: string
  publicKey: string
  state: 'pending' | 'enrolled'
}
type Item = {
  ciphertext: string
  keys: { deviceId: string; wrapped: string }[]
  updatedAt: string
}

// The backend's vault routes, in memory.
const backend = {
  devices: [] as Device[],
  items: new Map<string, Item>(),
  calls: [] as string[],
  failDevices: false,
  /** Runs once while a write prepares its keys (the device list is read then). */
  duringPrep: null as null | (() => void),
  /** The account each PUT went out under. */
  putAccounts: [] as unknown[],
  /** What other vaults share with this computer, as `/vault/computers/...` answers. */
  shared: new Map<string, { deviceId: string; item: Item }>(),
}
const fail = (status: number) => Object.assign(new Error(String(status)), { status })
let clock = 0
const tick = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString()

function route(method: string, url: string, body: Record<string, unknown>) {
  const [, , kind, id, action] = url.split('/')

  if (kind === 'computers') {
    const owner = new URL(url, 'http://backend').searchParams.get('user')

    if (owner) return backend.shared.get(owner)
    const vaults = [...backend.shared.keys()]

    return { vaults, items: vaults.map((userId) => ({ userId, name: '', item: 'claude' })) }
  }
  if (action === 'computer') return {}

  if (kind === 'devices' && method === 'GET') {
    if (backend.failDevices) throw fail(503)
    const prep = backend.duringPrep

    backend.duringPrep = null
    prep?.()

    return { devices: backend.devices }
  }
  if (kind === 'devices' && method === 'POST' && !id) {
    const device: Device = {
      id: randomUUID(),
      name: body.name as string,
      publicKey: body.publicKey as string,
      state: backend.devices.length ? 'pending' : 'enrolled',
    }

    backend.devices.push(device)

    return { device }
  }
  const device = backend.devices.find((d) => d.id === id)

  if (kind === 'devices' && action === 'approve' && device) {
    device.state = 'enrolled'

    return {}
  }
  if (kind === 'devices' && method === 'DELETE') {
    backend.devices = backend.devices.filter((d) => d.id !== id)

    return {}
  }
  if (kind === 'items' && !id)
    return {
      items: [...backend.items].map(([name, item]) => ({
        name,
        updatedAt: item.updatedAt,
        deviceIds: item.keys.map((k) => k.deviceId),
      })),
    }
  const item = backend.items.get(id)

  if (method === 'GET' && item) return { item }
  if (method === 'PUT') {
    if ((item?.updatedAt ?? null) !== body.updatedAt) throw fail(409)
    const { ciphertext, keys } = body as Item

    return backend.items.set(id, { ciphertext, keys, updatedAt: tick() }) && {}
  }
  if (method === 'DELETE') return backend.items.delete(id) && {}
  throw fail(404)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-test-'))
/** The signed-in person; `switchAfter` changes it after that many more reads (an account switch). */
const session = {
  userId: 'u1',
  switchAfter: -1,
  next() {
    if (this.switchAfter === 0) this.userId = 'u2'
    if (this.switchAfter >= 0) this.switchAfter--

    return this.userId
  },
}
const keychain = { failSet: false, entries: new Map<string, string>(), secure: false }

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ api: 'http://backend', userId: session.next(), token: 't' }),
  },
})
mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (
      method: string,
      url: string,
      body?: Record<string, unknown>,
      opts?: { account?: unknown },
    ) => {
      backend.calls.push(`${method} ${url}`)
      if (method === 'PUT') backend.putAccounts.push(opts?.account)

      return route(method, url, body ?? {})
    },
  },
})
mock.module('../auth/token-store.ts', {
  namedExports: {
    secureStorageEnabled: () => keychain.secure,
    keychainFor: () => ({
      get: async (k: string) => keychain.entries.get(k) ?? null,
      set: async (k: string, v: string) => {
        if (keychain.failSet) throw new Error('no keychain')
        keychain.entries.set(k, v)
      },
      delete: async (k: string) => keychain.entries.delete(k),
    }),
  },
})
mock.module('../cli-config-path.ts', {
  namedExports: { DESKTOP_CONFIG_PATH: path.join(dir, 'desktop.yaml') },
})

const vault = await import('./vault.ts')
const computer = await import('./computer.ts')
const trust = await import('../mexerica/vault-trust.ts')
const { confirmDevice, confirmedDeviceIds } = await import('../mexerica/vault-trust-channels.ts')
const { waitingFor } = await import('../mexerica/vault-trust.ts')
const { APPROVAL_MS, deviceConfirm, vaultGate } = await import('../mexerica/vault-confirm.ts')

beforeEach(() => {
  Object.assign(session, { userId: 'u1', switchAfter: -1 })
  backend.devices = []
  backend.items.clear()
  backend.calls = []
  backend.duringPrep = null
  backend.putAccounts = []
  backend.shared.clear()
  Object.assign(keychain, { failSet: false, secure: false, entries: new Map() })
  fs.rmSync(path.join(dir, 'vault-u1.yaml'), { force: true })
  fs.rmSync(path.join(dir, 'vault-trust-u1.yaml'), { force: true })
})

/** The person compared this device's code here (MEP-658). */
const confirmHere = (device: Device) => trust.trustPrint(trust.printOf(device.publicKey), device.id)

/** A device that is not this app: a CLI, say, with its own key. */
function otherDevice(state: Device['state']) {
  const key = generateDeviceKey()
  const device: Device = {
    id: randomUUID(),
    name: 'other',
    publicKey: key.publicKey.toString('base64'),
    state,
  }

  backend.devices.push(device)

  return { device, privateKey: key.privateKey }
}

const holders = (name: string) => backend.items.get(name)?.keys.map((k) => k.deviceId)
const at = (name: string) => backend.items.get(name)?.updatedAt as string

test('a server that accepts any recipients cannot get a computer-only write from Desktop', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const box = otherDevice('enrolled')

  box.device.computer = true
  await confirmHere(box.device)
  assert.equal((await vault.status()).devices.find((d) => d.id === box.device.id)?.computer, true)
  await assert.rejects(
    vault.setItem('example', 'fixture', [box.device.id], null),
    /vault_personal_reader_required/,
  )
  assert.equal(backend.items.size, 0)
  await vault.setItem('example', 'fixture', [mine, box.device.id], null)
  await assert.rejects(
    vault.shareItem('example', [box.device.id], at('example')),
    /vault_personal_reader_required/,
  )
  assert.deepEqual(holders('example'), [mine, box.device.id])
  assert.equal(await vault.getItem('example'), 'fixture')
})

test('the first device is trusted, and only the devices picked can open what it saves', async () => {
  const status = await vault.enroll()
  const mine = status.thisDeviceId as string

  assert.equal(status.devices[0].state, 'enrolled')
  const other = otherDevice('enrolled')

  otherDevice('enrolled')
  await confirmHere(other.device)
  await vault.setItem('github-token', 'ghp_example', [mine, other.device.id], null)
  assert.equal(await vault.getItem('github-token'), 'ghp_example')
  assert.deepEqual(holders('github-token'), [mine, other.device.id])
  const wrapped = backend.items
    .get('github-token')
    ?.keys.find((k) => k.deviceId === other.device.id)

  assert.ok(wrapped)
  assert.equal(unwrap(wrapped.wrapped, 'github-token', other.privateKey).length, 32)
})

test('sharing wraps the same key for a device added and drops the one left out', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const box = otherDevice('enrolled')

  await confirmHere(box.device)
  await vault.setItem('deploy', 'secret', [mine], null)
  const before = backend.items.get('deploy')?.ciphertext
  const first = at('deploy')

  await vault.shareItem('deploy', [mine, box.device.id], first)
  const shared = backend.items.get('deploy')

  assert.equal(shared?.ciphertext, before)
  const wrapped = shared?.keys.find((k) => k.deviceId === box.device.id)

  assert.ok(wrapped)
  assert.equal(unwrap(wrapped.wrapped, 'deploy', box.privateKey).length, 32)

  await vault.shareItem('deploy', [mine], at('deploy'))
  assert.deepEqual(holders('deploy'), [mine])
  // A choice made on an older read is refused, so it cannot undo the change above.
  await assert.rejects(vault.shareItem('deploy', [mine, box.device.id], first), /409/)
  await assert.rejects(vault.setItem('deploy', 'new', [mine], null), /409/)
  assert.deepEqual(holders('deploy'), [mine])
  // A device not given the item cannot open it from here either.
  backend.items.set('other', {
    ciphertext: 'c',
    keys: [{ deviceId: box.device.id, wrapped: 'w' }],
    updatedAt: tick(),
  })
  await assert.rejects(vault.getItem('other'), /not shared with this device/)
})

test('approve sends only the key whose fingerprint was compared, and wraps nothing', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string

  await vault.setItem('github-token', 'ghp_example', [mine], null)
  const pending = otherDevice('pending')
  const shown = fingerprint(Buffer.from(pending.device.publicKey, 'base64'))

  // The backend swaps the key after the dialog showed the real one.
  pending.device.publicKey = generateDeviceKey().publicKey.toString('base64')
  await assert.rejects(vault.approve(pending.device.id, shown), /key changed/)
  assert.ok(!backend.calls.some((c) => c.endsWith('/approve')))

  const real = otherDevice('pending')

  await vault.approve(real.device.id, fingerprint(Buffer.from(real.device.publicKey, 'base64')))
  // It gets items as they are shared with it.
  assert.deepEqual(holders('github-token'), [mine])
})

test('a device whose key could not be kept is taken back out of the vault', async () => {
  Object.assign(keychain, { secure: true, failSet: true })
  await assert.rejects(vault.enroll(), /no keychain/)
  assert.deepEqual(backend.devices, [])
})

test('a computer with a very long name still joins the vault', async (t) => {
  t.mock.method(os, 'hostname', () => 'm'.repeat(80))
  await vault.enroll()
  assert.equal(backend.devices[0]?.name, `${'m'.repeat(54)} (Desktop)`)
})

test('two enrolls at once add one device', async () => {
  await Promise.all([vault.enroll(), vault.enroll()])
  assert.equal(backend.devices.length, 1)
})

test('a pending device cannot read, and removing this device forgets its key', async () => {
  otherDevice('enrolled')
  const status = await vault.enroll()

  assert.ok(status.thisDeviceId)
  await assert.rejects(vault.getItem('github-token'), /Approve this device/)
  await vault.removeDevice(status.thisDeviceId)
  assert.equal(fs.existsSync(path.join(dir, 'vault-u1.yaml')), false)
  assert.equal((await vault.status()).thisDeviceId, null)
})

test('names and sizes are checked before anything is sent', async () => {
  await vault.enroll()
  backend.calls = []
  await assert.rejects(vault.setItem('../x', 'v', [], null), /A name is/)
  await assert.rejects(vault.setItem('big', 'x'.repeat(64 * 1024 + 1), [], null), /at most 64 KiB/)
  assert.ok(!backend.calls.some((c) => c.startsWith('PUT')))
})

test('what another person shares with this computer opens with this device’s own key', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const desktopKey = Buffer.from(backend.devices[0].publicKey, 'base64')
  const key = Buffer.alloc(32, 5)

  // Alice's vault holds this computer as a device of hers, with the key this device holds.
  backend.shared.set('alice', {
    deviceId: 'alice-device',
    item: {
      ciphertext: seal(key, 'claude-code-oauth-token', Buffer.from('sk-ant-oat01-fictional')),
      keys: [
        { deviceId: 'alice-device', wrapped: wrap(key, 'claude-code-oauth-token', desktopKey) },
      ],
      updatedAt: tick(),
    },
  })
  assert.deepEqual(await computer.sharedWithComputer('mac-1'), {
    vaults: ['alice'],
    items: [{ userId: 'alice', name: '', item: 'claude' }],
  })
  await computer.sharedWithComputer('mac-1')
  // Linked to its computer once, then only asked.
  assert.deepEqual(
    backend.calls.filter((c) => c.startsWith('PUT')),
    [`PUT /vault/devices/${mine}/computer`],
  )
  assert.equal(
    await computer.sharedItem('claude-code-oauth-token', 'alice', 'mac-1'),
    'sk-ant-oat01-fictional',
  )
})

test('a new key goes only to devices confirmed here; one the list adds or re-keys waits', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const extra = otherDevice('enrolled')

  await confirmHere(phone.device)
  // The list now gives the phone another key: what this app confirmed no longer matches.
  const real = phone.device.publicKey

  phone.device.publicKey = generateDeviceKey().publicKey.toString('base64')
  await vault.setItem('token', 'secret', [mine, phone.device.id, extra.device.id], null)
  assert.deepEqual(holders('token'), [mine])
  await vault.shareItem('token', [mine, phone.device.id, extra.device.id], at('token'))
  assert.deepEqual(holders('token'), [mine])
  assert.deepEqual(await confirmedDeviceIds(), [mine])

  // Its real key back, the phone gets what it missed once confirmed; the extra one never did.
  phone.device.publicKey = real
  await assert.rejects(confirmDevice(extra.device.id, 'not-the-code'), /key changed/)
  // Not confirmed on this device (MEP-1568): nothing is handed over.
  await assert.rejects(
    confirmDevice(phone.device.id, fingerprint(Buffer.from(real, 'base64')), {
      confirm: async () => {
        throw new Error('mexerica-vault-confirm-declined')
      },
    }),
    /declined/,
  )
  assert.deepEqual(holders('token'), [mine])
  assert.equal(await confirmDevice(phone.device.id, fingerprint(Buffer.from(real, 'base64'))), 1)
  assert.deepEqual(holders('token'), [mine, phone.device.id])
  const wrapped = backend.items.get('token')?.keys.find((k) => k.deviceId === phone.device.id)

  assert.equal(unwrap(wrapped!.wrapped, 'token', phone.privateKey).length, 32)
  assert.equal(await confirmDevice(phone.device.id, fingerprint(Buffer.from(real, 'base64'))), 0)
})

test('a device approved here is confirmed here', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('pending')

  await vault.approve(phone.device.id, fingerprint(Buffer.from(phone.device.publicKey, 'base64')))
  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  assert.deepEqual(holders('token'), [mine, phone.device.id])
})

test('a list that gives this device a key it does not hold is refused', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const me = backend.devices.find((d) => d.id === mine)!

  me.publicKey = generateDeviceKey().publicKey.toString('base64')
  await assert.rejects(vault.setItem('token', 'secret', [mine], null), /key it does not hold/)
  assert.equal(backend.items.size, 0)
})

test('removing a device here drops its trust: listed again, it waits for a new comparison', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const laptop = otherDevice('enrolled')

  await confirmHere(phone.device)
  await confirmHere(laptop.device)
  await vault.removeDevice(phone.device.id)
  // The server lists the removed phone again, same key, as enrolled.
  backend.devices.push(phone.device)
  await vault.setItem('token', 'secret', [mine, phone.device.id, laptop.device.id], null)
  assert.deepEqual(holders('token'), [mine, laptop.device.id])
  // The laptop, offline or not, is still listed and still trusted: only a removal drops trust.
  assert.deepEqual(await confirmedDeviceIds(), [mine, laptop.device.id])
})

test('a removal drops the key compared here, even when the list shows another one then', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('pending')
  const real = phone.device.publicKey

  await vault.approve(phone.device.id, fingerprint(Buffer.from(real, 'base64')))
  phone.device.publicKey = generateDeviceKey().publicKey.toString('base64')
  await vault.removeDevice(phone.device.id)
  phone.device.publicKey = real
  backend.devices.push(phone.device)
  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  assert.deepEqual(holders('token'), [mine])
})

test('the same key under another id is not trusted: it waits for a new comparison', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  // A device that left adds its old key again, under a new id, and is enrolled.
  const again: Device = { ...phone.device, id: randomUUID() }

  backend.devices.push(again)
  await vault.setItem('token', 'secret', [mine, again.id], null)
  assert.deepEqual(holders('token'), [mine])
  assert.deepEqual(await confirmedDeviceIds(), [mine, phone.device.id])
})

test('a compared device removed on another device is forgotten here when the Vault opens', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const offline = otherDevice('enrolled')

  await confirmHere(phone.device)
  await confirmHere(offline.device)
  await vault.setItem('kept', 'secret', [mine], null)
  // Removed on another device: the list no longer has it. The offline one is still listed.
  backend.devices = backend.devices.filter((d) => d.id !== phone.device.id)
  assert.deepEqual(await confirmedDeviceIds(), [mine, offline.device.id])
  // Listed again with the same id and key: it is not trusted until compared again.
  backend.devices.push(phone.device)
  await vault.setItem('token', 'secret', [mine, phone.device.id, offline.device.id], null)
  assert.deepEqual(holders('token'), [mine, offline.device.id])
  // No item was touched by forgetting.
  assert.deepEqual(holders('kept'), [mine])
})

test('a failed, partial or other-account list forgets nothing', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  const all = [...backend.devices]
  const without = all.filter((d) => d.id !== phone.device.id)

  // A failed request: nothing is read, nothing forgotten.
  backend.failDevices = true
  await assert.rejects(confirmedDeviceIds(), /503/)
  backend.failDevices = false
  // A list that is not this vault's: this device is missing from it.
  backend.devices = [phone.device].filter((d) => d.id !== phone.device.id)
  assert.deepEqual(await confirmedDeviceIds(), [])
  // The account changes while the list is read.
  backend.devices = without
  session.switchAfter = 1
  await confirmedDeviceIds()
  Object.assign(session, { userId: 'u1', switchAfter: -1 })
  backend.devices = all
  assert.deepEqual(await confirmedDeviceIds(), [mine, phone.device.id])
})

test('a list that is not well formed forgets nothing', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  const { forgetAbsent } = trust

  // A device without a key in it: the answer is not what a vault list is.
  await forgetAbsent(
    [...backend.devices.filter((d) => d.id !== phone.device.id), { id: 'x' } as Device],
    'u1',
    mine,
  )
  assert.deepEqual(await confirmedDeviceIds(), [mine, phone.device.id])
})

/** The real confirmation in front of the real write (MEP-1568): fictional device and account. */
function confirmedWrites(answer: 'yes' | 'no' = 'yes') {
  const sys = { now: 0, epoch: 1, lock: () => {} }
  const confirm = deviceConfirm({
    canAsk: () => true,
    ask: async () => {
      if (answer === 'no') throw new Error('cancelled')
    },
    now: () => sys.now,
    onLock: (forget) => {
      sys.lock = forget
    },
  })
  const gate = vaultGate({
    confirm,
    account: async () => ({ epoch: sys.epoch, userId: session.userId }) as never,
    items: vault.allItems,
    own: async () => (await vault.loadDevice())?.deviceId ?? null,
    words: { show: (name) => `show ${name}`, share: (name) => `share ${name}` },
  })

  return { sys, gate }
}

const noPut = () => assert.ok(!backend.calls.some((c) => c.startsWith('PUT')))

test('a yes that holds sends the widening write under the account it was given to', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  const { gate } = confirmedWrites()

  await vault.setItem('example', 'fixture', [mine], null)
  backend.putAccounts = []
  const still = await gate.beforeShare(7, 'example', [mine, phone.device.id])

  await vault.shareItem('example', [mine, phone.device.id], at('example'), still)
  assert.deepEqual(holders('example'), [mine, phone.device.id])
  assert.deepEqual(backend.putAccounts, [{ epoch: 1, userId: 'u1' }])
})

test('a lock, a sleep, another sign-in or five minutes while keys are prepared send nothing', async () => {
  const cases: [string, (sys: ReturnType<typeof confirmedWrites>['sys']) => void][] = [
    ['lock or sleep', (sys) => sys.lock()],
    ['another sign-in', (sys) => sys.epoch++],
    [
      'five minutes',
      (sys) => {
        sys.now += APPROVAL_MS
      },
    ],
  ]
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  await vault.setItem('example', 'fixture', [mine], null)
  for (const [, invalidate] of cases) {
    const { sys, gate } = confirmedWrites()

    backend.calls = []
    let still = await gate.beforeShare(7, 'example', [mine, phone.device.id])

    backend.duringPrep = () => invalidate(sys)
    await assert.rejects(
      vault.shareItem('example', [mine, phone.device.id], at('example'), still),
      /mexerica-vault-confirm-declined/,
    )
    const again = confirmedWrites()

    still = await again.gate.beforeShare(7, 'other', [mine, phone.device.id])
    backend.duringPrep = () => invalidate(again.sys)
    await assert.rejects(
      vault.setItem('other', 'fixture-2', [mine, phone.device.id], null, still),
      /mexerica-vault-confirm-declined/,
    )
    noPut()
  }
  assert.deepEqual(holders('example'), [mine])
  assert.equal(backend.items.has('other'), false)
})

test('a cancelled ask is a quiet no: nothing is prepared or sent', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')

  await confirmHere(phone.device)
  backend.calls = []
  await assert.rejects(
    confirmedWrites('no').gate.beforeShare(7, 'other', [mine, phone.device.id]),
    /mexerica-vault-confirm-declined/,
  )
  noPut()
})

test('confirming a device: a lock while its first item is prepared hands over nothing', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const real = phone.device.publicKey

  phone.device.publicKey = generateDeviceKey().publicKey.toString('base64')
  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  await vault.setItem('second', 'secret-2', [mine, phone.device.id], null)
  phone.device.publicKey = real
  const { sys, gate } = confirmedWrites()

  backend.calls = []
  await assert.rejects(
    confirmDevice(phone.device.id, fingerprint(Buffer.from(real, 'base64')), {
      confirm: async (device) => {
        const still = await gate.require(7, `trust ${device}`)

        // After the yes: the next device list read is the first item's key preparation.
        backend.duringPrep = () => sys.lock()

        return still
      },
    }),
    /mexerica-vault-confirm-declined/,
  )
  noPut()
  assert.deepEqual(holders('token'), [mine])
  assert.deepEqual(holders('second'), [mine])
})

test('confirming a device: a lock or another sign-in before the trust is written writes nothing and keeps what waits', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const print = fingerprint(Buffer.from(phone.device.publicKey, 'base64'))

  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  assert.deepEqual(await waitingFor(phone.device.id), ['item:token'])
  backend.calls = []
  for (const invalidate of [
    (sys: ReturnType<typeof confirmedWrites>['sys']) => sys.lock(),
    (sys: ReturnType<typeof confirmedWrites>['sys']) => {
      sys.epoch++
    },
  ]) {
    const { sys, gate } = confirmedWrites()

    await assert.rejects(
      confirmDevice(phone.device.id, print, {
        confirm: async (device) => {
          const still = await gate.require(7, `trust ${device}`)
          let checks = 0

          // The trust file is picked and read under the yes; it changes right before it is written.
          return async () => {
            const account = await still()

            if (++checks === 2) invalidate(sys)

            return account
          }
        },
      }),
      /mexerica-vault-confirm-declined/,
    )
    assert.deepEqual(await confirmedDeviceIds(), [mine])
    assert.deepEqual(await waitingFor(phone.device.id), ['item:token'])
  }
  noPut()
})

test('confirming a device: what a lock stopped keeps waiting and is handed over on the next yes', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const print = fingerprint(Buffer.from(phone.device.publicKey, 'base64'))

  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  const { sys, gate } = confirmedWrites()

  assert.equal(
    await confirmDevice(phone.device.id, print, {
      confirm: async (device) => {
        const still = await gate.require(7, `trust ${device}`)

        backend.duringPrep = () => sys.lock()

        return still
      },
    }),
    0,
  )
  assert.deepEqual(holders('token'), [mine])
  assert.deepEqual(await waitingFor(phone.device.id), ['item:token'])
  const again = confirmedWrites()

  assert.equal(
    await confirmDevice(phone.device.id, print, {
      confirm: (device) => again.gate.require(7, `trust ${device}`),
    }),
    1,
  )
  assert.deepEqual(holders('token'), [mine, phone.device.id])
  assert.deepEqual(await waitingFor(phone.device.id), [])
})

test('confirming a device: a lock while the trust file is being written leaves no trust, no temp file and what waits', async () => {
  const mine = (await vault.enroll()).thisDeviceId as string
  const phone = otherDevice('enrolled')
  const print = fingerprint(Buffer.from(phone.device.publicKey, 'base64'))
  const temps = () =>
    fs.readdirSync(dir).filter((f) => f.startsWith('vault-trust-') && f.endsWith('.tmp'))

  await vault.setItem('token', 'secret', [mine, phone.device.id], null)
  backend.calls = []
  const trustFile = path.join(dir, 'vault-trust-u1.yaml')
  const before = fs.readFileSync(trustFile, 'utf-8')
  const { sys, gate } = confirmedWrites()
  const seenTemps: number[] = []

  await assert.rejects(
    confirmDevice(phone.device.id, print, {
      confirm: async (device) => {
        const still = await gate.require(7, `trust ${device}`)
        let checks = 0

        return async () => {
          // The third check runs with the new trust already written beside the file: lock then.
          if (++checks === 3) {
            seenTemps.push(temps().length)
            sys.lock()
          }

          return still()
        }
      },
    }),
    /mexerica-vault-confirm-declined/,
  )
  assert.deepEqual(seenTemps, [1])
  assert.deepEqual(temps(), [])
  assert.equal(fs.readFileSync(trustFile, 'utf-8'), before)
  assert.deepEqual(await confirmedDeviceIds(), [mine])
  assert.deepEqual(await waitingFor(phone.device.id), ['item:token'])
  noPut()
  // With a yes that holds, the same confirmation trusts it and hands it what waited.
  const again = confirmedWrites()

  assert.equal(
    await confirmDevice(phone.device.id, print, {
      confirm: (device) => again.gate.require(7, `trust ${device}`),
    }),
    1,
  )
  assert.deepEqual(await confirmedDeviceIds(), [mine, phone.device.id])
  assert.deepEqual(await waitingFor(phone.device.id), [])
  assert.deepEqual(temps(), [])
})
