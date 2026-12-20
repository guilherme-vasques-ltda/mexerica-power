import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createTotpStore } from './store.ts'

import type { TotpStoreDeps, TotpTarget } from './store.ts'

// A synthetic 20-byte key (RFC 6238's SHA1 seed) as Base32; no real secret.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const URI = `otpauth://totp/Example:ana?secret=${SECRET}&issuer=Example`
const DOMAINS = ['https://login.example.com']
const API = 'https://api.example'
const INDEX = `u1@${API}#d1#index`
const open = () => true
/** One turn of the event loop, as a real credential store takes. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 1))

function memoryKeychain() {
  const items = new Map<string, string>()
  const calls: string[] = []

  return {
    items,
    calls,
    /** Which writes and deletes the store refuses, by account name. */
    failSet: (_account: string) => false,
    failDelete: (_account: string) => false,
    async get(account: string) {
      calls.push(`get ${account}`)
      await tick()

      return items.get(account) ?? null
    },
    async set(account: string, value: string) {
      calls.push(`set ${account}`)
      await tick()
      if (this.failSet(account)) throw new Error('keychain locked')
      items.set(account, value)
    },
    async delete(account: string) {
      calls.push(`delete ${account}`)
      await tick()
      if (this.failDelete(account) || !items.has(account)) throw new Error('keychain refused')
      items.delete(account)
    },
  }
}

function setup(over: Partial<TotpStoreDeps> = {}) {
  const keychain = memoryKeychain()
  const logins = new Map<string, { revision: number; type: string }>([
    ['e1', { revision: 3, type: 'login' }],
    ['e2', { revision: 1, type: 'login' }],
    ['s1', { revision: 1, type: 'site' }],
  ])
  const account = { userId: 'u1', api: API, deviceId: 'd1' }
  /** The session's sign-out: aborted, and a new one, each time the account changes. */
  const session = { controller: new AbortController() }
  const deps: TotpStoreDeps = {
    secure: () => true,
    keychain,
    who: async () => ({ ...account, signal: session.controller.signal }),
    login: async (id) => {
      await tick()
      const found = logins.get(id)

      if (!found) throw new Error('not shared')

      return found
    },
    listIds: async () => [...logins.keys()],
    ...over,
  }
  const target = (id: string, revision: number): TotpTarget => ({
    ...account,
    signal: session.controller.signal,
    id,
    revision,
  })
  /** Another sign-in, of `to` or of the same account again: the old session's signal aborts. */
  const signIn = (to: Partial<typeof account> = {}) => {
    session.controller.abort()
    session.controller = new AbortController()
    Object.assign(account, to)
  }
  /** The same store after the app restarts: nothing kept in memory. */
  const restart = () => createTotpStore(deps)

  return { store: createTotpStore(deps), keychain, logins, account, target, restart, signIn, deps }
}

/** The items holding a key, by account name: everything but the index. */
const keyItems = (items: Map<string, string>) =>
  [...items.keys()].filter((account) => !account.endsWith('#index'))
const indexOf = (items: Map<string, string>) =>
  JSON.parse(items.get(INDEX) ?? '{}') as { items?: string[]; trash?: string[] }

test('nothing is kept without a supported, secure credential store', async () => {
  const { store, keychain, target } = setup({ secure: () => false })

  assert.deepEqual(await store.state('e1'), { state: 'unavailable' })
  assert.deepEqual(await store.save(target('e1', 3), URI, DOMAINS, open), {
    ok: false,
    code: 'unavailable',
  })
  assert.deepEqual(await store.remove('e1'), { ok: false, code: 'unavailable' })
  await store.reconcile()
  assert.equal(keychain.calls.length, 0)
})

test('saves a login code bound to account, device, login and revision, then reports it', async () => {
  const { store, keychain, target } = setup()

  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.deepEqual(await store.save(target('e1', 3), URI, DOMAINS, open), { ok: true })
  assert.deepEqual(await store.state('e1'), { state: 'configured', origins: DOMAINS, revision: 3 })
  const [account] = keyItems(keychain.items)

  assert.match(account!, /^u1@https:\/\/api\.example#d1#e1#[\w-]{12}$/u)
  assert.deepEqual(indexOf(keychain.items), {
    v: 1,
    items: [account!.split('#').slice(-2).join('#')],
    trash: [],
  })
  const raw = keychain.items.get(account!)!

  assert.deepEqual(Object.keys(JSON.parse(raw) as object).sort(), [
    'algorithm',
    'api',
    'deviceId',
    'digits',
    'id',
    'key',
    'origins',
    'period',
    'revision',
    'slot',
    'userId',
    'v',
  ])
  // The link, its label and issuer are not kept.
  assert.ok(!raw.includes('otpauth'))
  assert.ok(!raw.includes('Example'))
  assert.ok(!raw.includes(SECRET))
})

test('a refused link, origin list or id keeps nothing and says only a fixed code', async () => {
  const { store, keychain, target } = setup()

  for (const [t, uri, domains] of [
    [target('e1', 3), `${URI}&counter=1`, DOMAINS],
    [target('e1', 3), URI, ['http://x.example.com']],
    [target('e1', 3), URI, []],
    [target('E1', 3), URI, DOMAINS],
  ] as const) {
    const answer = await store.save(t, uri, domains, open)

    assert.equal(answer.ok, false)
    assert.deepEqual(Object.keys(answer).sort(), ['code', 'ok'])
  }
  assert.equal(keychain.calls.filter((call) => !call.startsWith('get')).length, 0)
})

test('only a login at the revision the person saw takes a code', async () => {
  const { store, keychain, target } = setup()

  assert.deepEqual(await store.save(target('s1', 1), URI, DOMAINS, open), {
    ok: false,
    code: 'not_a_login',
  })
  assert.deepEqual(await store.save(target('e1', 2), URI, DOMAINS, open), {
    ok: false,
    code: 'revision_changed',
  })
  assert.deepEqual(await store.save(target('missing', 1), URI, DOMAINS, open), {
    ok: false,
    code: 'unavailable',
  })
  assert.equal(keychain.items.size, 0)
})

test('a new revision of the login suspends the code until the person confirms it', async () => {
  const { store, logins, target } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  logins.set('e1', { revision: 4, type: 'login' })
  assert.deepEqual(await store.state('e1'), { state: 'needs_confirmation', origins: DOMAINS })
  assert.deepEqual(await store.confirm('e1', 3), { ok: false, code: 'revision_changed' })
  assert.deepEqual(await store.confirm('e1', 4), { ok: true })
  assert.deepEqual(await store.state('e1'), { state: 'configured', origins: DOMAINS, revision: 4 })
  logins.set('e1', { revision: 5, type: 'note' })
  assert.deepEqual(await store.confirm('e1', 5), { ok: false, code: 'not_a_login' })
  assert.deepEqual(await store.confirm('e2', 1), { ok: false, code: 'absent' })
})

test('another account or device does not open the code, nor an item under another name', async () => {
  const { store, account, keychain, target } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  account.deviceId = 'd2'
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  account.deviceId = 'd1'
  account.userId = 'u2'
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  account.userId = 'u1'
  // The index naming e1's item for e2 is refused by the item's own binding.
  const [item] = indexOf(keychain.items).items!

  keychain.items.set(
    INDEX,
    JSON.stringify({ v: 1, items: [item!.replace('e1#', 'e2#')], trash: [] }),
  )
  keychain.items.set(
    `u1@${API}#d1#${item!.replace('e1#', 'e2#')}`,
    keychain.items.get(`u1@${API}#d1#${item!}`)!,
  )
  assert.deepEqual(await store.state('e2'), { state: 'absent' })
})

test('a login that cannot be read now answers unavailable and keeps the code', async () => {
  const { store, keychain, target, logins } = setup({ listIds: async () => null })

  await store.save(target('e1', 3), URI, DOMAINS, open)
  logins.delete('e1')
  assert.deepEqual(await store.state('e1'), { state: 'unavailable' })
  await store.reconcile()
  assert.equal(keyItems(keychain.items).length, 1)
})

test('an index that cannot be read is never overwritten', async () => {
  const { store, keychain, target } = setup()

  keychain.items.set(INDEX, '{"v":1,"items":"not a list"}')
  assert.deepEqual(await store.state('e1'), { state: 'unavailable' })
  assert.deepEqual(await store.save(target('e1', 3), URI, DOMAINS, open), {
    ok: false,
    code: 'unavailable',
  })
  assert.deepEqual(await store.remove('e1'), { ok: false, code: 'unavailable' })
  await store.reconcile()
  assert.equal(keychain.items.get(INDEX), '{"v":1,"items":"not a list"}')
  assert.deepEqual(keyItems(keychain.items), [])
})

test('a failed write of the new item keeps the earlier code and leaves nothing behind', async () => {
  const { store, keychain, target } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  const before = new Map(keychain.items)

  keychain.failSet = (account) => !account.endsWith('#index')
  assert.deepEqual(await store.save(target('e1', 3), URI, ['https://other.example.com'], open), {
    ok: false,
    code: 'unavailable',
  })
  assert.deepEqual(await store.state('e1'), { state: 'configured', origins: DOMAINS, revision: 3 })
  assert.deepEqual(keychain.items, before)
})

test('a failed index commit keeps the earlier code; the new item is deleted, now or later', async () => {
  const { store, keychain, target, restart } = setup()
  let indexWrites = 0

  // The trash entry goes in, then the commit fails.
  keychain.failSet = (account) => account === INDEX && ++indexWrites === 2
  assert.deepEqual(await store.save(target('e1', 3), URI, DOMAINS, open), {
    ok: false,
    code: 'unavailable',
  })
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.deepEqual(await restart().state('e1'), { state: 'absent' })
  assert.deepEqual(keyItems(keychain.items), [])
  // Same with an earlier code, and a store that also refuses the cleanup for now.
  keychain.failSet = () => false
  await store.save(target('e1', 3), URI, DOMAINS, open)
  indexWrites = 0
  keychain.failSet = (account) => account === INDEX && ++indexWrites >= 2
  keychain.failDelete = () => true
  assert.equal((await store.save(target('e1', 3), URI, ['https://b.example.com'], open)).ok, false)
  assert.deepEqual(await restart().state('e1'), {
    state: 'configured',
    origins: DOMAINS,
    revision: 3,
  })
  assert.equal(keyItems(keychain.items).length, 2)
  keychain.failSet = () => false
  keychain.failDelete = () => false
  await restart().reconcile()
  assert.equal(keyItems(keychain.items).length, 1)
  assert.deepEqual(indexOf(keychain.items).trash, [])
})

test('saves of different logins at once are both kept and listed', async () => {
  const { store, keychain, target } = setup()

  assert.deepEqual(
    await Promise.all([
      store.save(target('e1', 3), URI, DOMAINS, open),
      store.save(target('e2', 1), URI, DOMAINS, open),
    ]),
    [{ ok: true }, { ok: true }],
  )
  assert.deepEqual(
    indexOf(keychain.items)
      .items!.map((item) => item.split('#')[0])
      .sort(),
    ['e1', 'e2'],
  )
  assert.equal((await store.state('e1')).state, 'configured')
  assert.equal((await store.state('e2')).state, 'configured')
  assert.equal(keyItems(keychain.items).length, 2)
})

test('saves of one login at once run one after the other; the last one stays', async () => {
  const { store, keychain, target } = setup()

  await Promise.all([
    store.save(target('e1', 3), URI, DOMAINS, open),
    store.save(target('e1', 3), URI, ['https://other.example.com'], open),
  ])
  assert.deepEqual(await store.state('e1'), {
    state: 'configured',
    origins: ['https://other.example.com'],
    revision: 3,
  })
  assert.equal(keyItems(keychain.items).length, 1)
})

test('a save stops when its window closes or the account changes while it is checked', async () => {
  const { store, keychain, target, account } = setup()
  let windowOpen = true
  const closing = store.save(target('e1', 3), URI, DOMAINS, () => windowOpen)

  await tick()
  windowOpen = false
  assert.deepEqual(await closing, { ok: false, code: 'cancelled' })
  const switching = store.save(target('e1', 3), URI, DOMAINS, open)

  await tick()
  Object.assign(account, { userId: 'u2', deviceId: 'd2' })
  assert.deepEqual(await switching, { ok: false, code: 'cancelled' })
  assert.deepEqual(keyItems(keychain.items), [])
  assert.ok(![...keychain.items.keys()].some((name) => name.startsWith('u2@')))
})

test('a window closed after the new item was written leaves no code', async () => {
  const { store, keychain, target } = setup()
  let windowOpen = true
  const set = keychain.set.bind(keychain)

  keychain.set = async (name: string, value: string) => {
    await set(name, value)
    if (!name.endsWith('#index')) windowOpen = false
  }
  assert.deepEqual(await store.save(target('e1', 3), URI, DOMAINS, () => windowOpen), {
    ok: false,
    code: 'cancelled',
  })
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.deepEqual(keyItems(keychain.items), [])
})

test('removing drops the code from the index first; a refused delete stays removed', async () => {
  const { store, keychain, target, restart } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  keychain.failDelete = () => true
  assert.deepEqual(await store.remove('e1'), { ok: true })
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  // A restart does not bring it back, and the item waits as trash.
  assert.deepEqual(await restart().state('e1'), { state: 'absent' })
  assert.equal(indexOf(keychain.items).trash!.length, 1)
  keychain.failDelete = () => false
  await restart().reconcile()
  assert.deepEqual(keyItems(keychain.items), [])
  assert.deepEqual(indexOf(keychain.items), { v: 1, items: [], trash: [] })
  assert.deepEqual(await store.remove('e1'), { ok: true })
})

test('a removal the index refuses says so and the code stays as it was', async () => {
  const { store, keychain, target, restart } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  keychain.failSet = (account) => account === INDEX
  keychain.failDelete = () => true
  assert.deepEqual(await store.remove('e1'), { ok: false, code: 'unavailable' })
  assert.equal((await restart().state('e1')).state, 'configured')
})

test('reconcile forgets the codes of logins deleted elsewhere, only when the list was read', async () => {
  const { store, keychain, logins, target } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  await store.save(target('e2', 1), URI, DOMAINS, open)
  logins.delete('e1')
  await store.reconcile()
  assert.deepEqual(await store.state('e1'), { state: 'absent' })
  assert.equal((await store.state('e2')).state, 'configured')
  assert.equal(keyItems(keychain.items).length, 1)
})

test("reconcile never forgets one account's codes from a list read as another", async () => {
  const { store, keychain, target, signIn, deps, account } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  // The list goes out as u1, and another account signs in before it answers: the live client
  // would answer for the new session, where u1's logins do not exist.
  const reconciling = createTotpStore({
    ...deps,
    listIds: async (session?: { signal?: AbortSignal }) => {
      signIn({ userId: 'u2', deviceId: 'd2' })
      if (session?.signal?.aborted) throw new Error('The account changed.')

      return []
    },
  })

  await reconciling.reconcile()
  signIn({ userId: 'u1', deviceId: 'd1' })
  assert.equal(account.userId, 'u1')
  assert.deepEqual(await store.state('e1'), { state: 'configured', origins: DOMAINS, revision: 3 })
  assert.equal(keyItems(keychain.items).length, 1)
})

test('reconcile stops when the account changes after the list was read', async () => {
  const { store, keychain, target, signIn, deps } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  await store.save(target('e2', 1), URI, DOMAINS, open)
  const reconciling = createTotpStore({
    ...deps,
    listIds: async () => {
      // The list was right for u1; u1 signs out and in again before anything is forgotten.
      queueMicrotask(() => signIn())

      return []
    },
  })

  await reconciling.reconcile()
  assert.equal((await store.state('e1')).state, 'configured')
  assert.equal((await store.state('e2')).state, 'configured')
  assert.equal(keyItems(keychain.items).length, 2)
})

test('a save stops when its session ends, even when the same account signs in again', async () => {
  const { store, keychain, target, signIn } = setup()
  const saving = store.save(target('e1', 3), URI, DOMAINS, open)

  await tick()
  signIn()
  assert.deepEqual(await saving, { ok: false, code: 'cancelled' })
  assert.deepEqual(keyItems(keychain.items), [])
})

test('a sign-out while forget reads the index deletes nothing', async () => {
  const { store, keychain, target, signIn, deps } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  const get = keychain.get.bind(keychain)
  let indexReads = 0

  // The list was right for u1 (e1 deleted elsewhere); u1 signs out during forget's own read.
  keychain.get = async (name: string) => {
    if (name === INDEX && ++indexReads === 2) signIn()

    return get(name)
  }
  await createTotpStore({ ...deps, listIds: async () => [] }).reconcile()
  keychain.get = get
  assert.deepEqual(await store.state('e1'), { state: 'configured', origins: DOMAINS, revision: 3 })
  assert.equal(keyItems(keychain.items).length, 1)
  assert.deepEqual(indexOf(keychain.items).trash, [])
})

test('a sign-out during a removal or a cleanup stops before any write or delete', async () => {
  const { store, keychain, target, signIn } = setup()

  await store.save(target('e1', 3), URI, DOMAINS, open)
  const get = keychain.get.bind(keychain)

  keychain.get = async (name: string) => {
    if (name === INDEX) signIn()

    return get(name)
  }
  assert.deepEqual(await store.remove('e1'), { ok: false, code: 'unavailable' })
  keychain.get = get
  assert.equal((await store.state('e1')).state, 'configured')
  assert.equal(keyItems(keychain.items).length, 1)
})
