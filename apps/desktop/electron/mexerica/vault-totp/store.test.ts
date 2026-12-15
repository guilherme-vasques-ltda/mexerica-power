import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createTotpStore } from './store.ts'

import type { TotpStoreDeps } from './store.ts'

// A synthetic 20-byte key (RFC 6238's SHA1 seed) as Base32; no real secret.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const URI = `otpauth://totp/Example:ana?secret=${SECRET}&issuer=Example`
const DOMAINS = ['https://login.example.com']

function memoryKeychain() {
  const items = new Map<string, string>()
  const calls: string[] = []

  return {
    items,
    calls,
    failSet: false,
    failDelete: false,
    async get(account: string) {
      calls.push(`get ${account}`)

      return items.get(account) ?? null
    },
    async set(account: string, value: string) {
      calls.push(`set ${account}`)
      if (this.failSet) throw new Error('keychain locked')
      items.set(account, value)
    },
    async delete(account: string) {
      calls.push(`delete ${account}`)
      if (this.failDelete) throw new Error('keychain locked')
      items.delete(account)
    },
  }
}

function setup(over: Partial<TotpStoreDeps> = {}) {
  const keychain = memoryKeychain()
  const logins = new Map<string, { revision: number; type: string }>([
    ['e1', { revision: 3, type: 'login' }],
    ['s1', { revision: 1, type: 'site' }],
  ])
  const account = { userId: 'u1', api: 'https://api.example', deviceId: 'd1' }
  const deps: TotpStoreDeps = {
    secure: () => true,
    keychain,
    who: async () => ({ ...account }),
    login: async (id) => {
      const found = logins.get(id)

      if (!found) throw new Error('not shared')

      return found as { revision: number; type: 'login' }
    },
    listIds: async () => [...logins.keys()],
    ...over,
  }

  return { store: createTotpStore(deps), keychain, logins, account }
}

test('nothing is kept without the secure credential store', async () => {
  const { store, keychain } = setup({ secure: () => false })

  assert.deepEqual(await store.state('e1'), { state: 'unavailable' })
  assert.deepEqual(await store.save('e1', 3, URI, DOMAINS), { ok: false, code: 'unavailable' })
  assert.equal(keychain.calls.length, 0)
})

test('saves a login code bound to account, device, item and revision, then reports it', async () => {
  const { store, keychain } = setup()

  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.deepEqual(await store.save('e1', 3, URI, DOMAINS), { ok: true })
  assert.deepEqual(await store.state('e1'), {
    state: 'configured',
    origins: DOMAINS,
    revision: 3,
  })
  const stored = [...keychain.items.entries()].find(([account]) => account.endsWith('#e1'))!

  assert.equal(stored[0], 'u1@https://api.example#d1#e1')
  const record = JSON.parse(stored[1]) as Record<string, unknown>

  assert.deepEqual(Object.keys(record).sort(), [
    'algorithm',
    'api',
    'deviceId',
    'digits',
    'id',
    'key',
    'origins',
    'period',
    'revision',
    'userId',
    'v',
  ])
  // The link, its label and issuer are not kept.
  assert.ok(!stored[1].includes('otpauth'))
  assert.ok(!stored[1].includes('Example'))
  assert.ok(!stored[1].includes(SECRET))
})

test('a refused link or origin list keeps nothing and says only a fixed code', async () => {
  const { store, keychain } = setup()

  assert.deepEqual(await store.save('e1', 3, `${URI}&counter=1`, DOMAINS), {
    ok: false,
    code: 'invalid_uri',
  })
  assert.deepEqual(await store.save('e1', 3, URI, ['http://x.example.com']), {
    ok: false,
    code: 'invalid_origin',
  })
  assert.deepEqual(await store.save('e1', 3, URI, []), { ok: false, code: 'invalid_origin' })
  assert.equal(keychain.items.size, 0)
})

test('only a login at the revision the person saw takes a code', async () => {
  const { store, keychain } = setup()

  assert.deepEqual(await store.save('s1', 1, URI, DOMAINS), { ok: false, code: 'not_a_login' })
  assert.deepEqual(await store.save('e1', 2, URI, DOMAINS), {
    ok: false,
    code: 'revision_changed',
  })
  assert.deepEqual(await store.save('missing', 1, URI, DOMAINS), {
    ok: false,
    code: 'unavailable',
  })
  assert.equal(keychain.items.size, 0)
})

test('a new revision of the login, a rotation included, suspends the code until confirmed', async () => {
  const { store, logins } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  logins.set('e1', { revision: 4, type: 'login' })
  assert.deepEqual(await store.state('e1'), { state: 'needs_confirmation', origins: DOMAINS })
  assert.equal(await store.forUse('e1'), null)
  assert.deepEqual(await store.confirm('e1', 3), { ok: false, code: 'revision_changed' })
  assert.deepEqual(await store.confirm('e1', 4), { ok: true })
  assert.deepEqual(await store.state('e1'), {
    state: 'configured',
    origins: DOMAINS,
    revision: 4,
  })
  const usable = await store.forUse('e1')

  assert.equal(usable?.revision, 4)
  assert.deepEqual(usable?.origins, DOMAINS)
  assert.equal(usable?.secret.digits, 6)
})

test('a login that is no longer a login never confirms', async () => {
  const { store, logins } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  logins.set('e1', { revision: 4, type: 'note' })
  assert.deepEqual(await store.confirm('e1', 4), { ok: false, code: 'not_a_login' })
  assert.equal(await store.forUse('e1'), null)
})

test('another account or device does not open the record', async () => {
  const { store, account, keychain } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  account.deviceId = 'd2'
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.equal(await store.forUse('e1'), null)
  account.deviceId = 'd1'
  account.userId = 'u2'
  assert.equal(await store.forUse('e1'), null)
  // A record copied under another item's name is refused by its own binding.
  account.userId = 'u1'
  const item = keychain.items.get('u1@https://api.example#d1#e1')!

  keychain.items.set('u1@https://api.example#d1#e2', item)
  assert.equal(await store.forUse('e2'), null)
})

test('a login that cannot be read now blocks use and keeps the record', async () => {
  const { store, keychain } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  const offline = createTotpStore({
    secure: () => true,
    keychain,
    who: async () => ({ userId: 'u1', api: 'https://api.example', deviceId: 'd1' }),
    login: async () => {
      throw new Error('offline')
    },
    listIds: async () => null,
  })

  assert.equal(await offline.forUse('e1'), null)
  assert.deepEqual(await offline.state('e1'), { state: 'unavailable' })
  await offline.reconcile()
  assert.ok(keychain.items.has('u1@https://api.example#d1#e1'))
})

test('a failed replacement keeps the previous code', async () => {
  const { store, keychain } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  const before = keychain.items.get('u1@https://api.example#d1#e1')

  keychain.failSet = true
  assert.deepEqual(await store.save('e1', 3, URI, ['https://other.example.com']), {
    ok: false,
    code: 'unavailable',
  })
  assert.equal(keychain.items.get('u1@https://api.example#d1#e1'), before)
})

test('saves of one item run one after the other', async () => {
  const { store, keychain } = setup()
  const order: string[] = []
  const set = keychain.set.bind(keychain)

  keychain.set = async (account: string, value: string) => {
    order.push(`start ${account.split('#').at(-1)!}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await set(account, value)
    order.push(`end ${account.split('#').at(-1)!}`)
  }
  await Promise.all([
    store.save('e1', 3, URI, DOMAINS),
    store.save('e1', 3, URI, ['https://other.example.com']),
  ])
  assert.deepEqual(order, [
    'start e1',
    'end e1',
    'start index',
    'end index',
    'start e1',
    'end e1',
    'start index',
    'end index',
  ])
  const state = await store.state('e1')

  assert.deepEqual('origins' in state && state.origins, ['https://other.example.com'])
})

test('removing deletes the record; a failed delete is retried on the next reconcile', async () => {
  const { store, keychain } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  keychain.failDelete = true
  assert.deepEqual(await store.remove('e1'), { ok: true })
  // Use stops at once even when the credential store did not delete it yet.
  assert.equal(await store.forUse('e1'), null)
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  // Pending in the index too, so a restart does not bring it back.
  const restarted = createTotpStore({
    secure: () => true,
    keychain,
    who: async () => ({ userId: 'u1', api: 'https://api.example', deviceId: 'd1' }),
    login: async () => ({ revision: 3, type: 'login' }),
    listIds: async () => ['e1'],
  })

  assert.equal(await restarted.forUse('e1'), null)
  keychain.failDelete = false
  await store.reconcile()
  assert.ok(!keychain.items.has('u1@https://api.example#d1#e1'))
})

test('reconcile deletes the codes of logins deleted elsewhere, only when the list was read', async () => {
  const { store, keychain, logins } = setup()

  await store.save('e1', 3, URI, DOMAINS)
  logins.delete('e1')
  await store.reconcile()
  assert.ok(!keychain.items.has('u1@https://api.example#d1#e1'))
  assert.deepEqual(await store.configured(), [])
})

test('lists the configured logins of this account and device', async () => {
  const { store, logins } = setup()

  logins.set('e2', { revision: 1, type: 'login' })
  await store.save('e1', 3, URI, DOMAINS)
  await store.save('e2', 1, URI, DOMAINS)
  assert.deepEqual((await store.configured()).sort(), ['e1', 'e2'])
})
