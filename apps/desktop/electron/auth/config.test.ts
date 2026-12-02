// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import yaml from 'js-yaml'

import { configFile } from './config.ts'
import { secureStorageEnabled } from './token-store.ts'

import type { UserInfo } from '../auth-status.ts'
import type { TokenStore } from './token-store.ts'

const USER: UserInfo = { id: 'u1', name: 'Bruce', email: 'bruce@example.com', username: 'bruce' }
const ACCOUNT = 'u1@https://api.nuphos.ai'
const API = 'https://api.nuphos.ai'
const BUILT_IN = 'https://api.mexerica.app'
const OTHER = 'https://nuphos.example.com'
const OLD_ITEM = 'an-older-item'

async function harness({
  secure = true,
  failSet = false,
  gated = false,
  gatedGet = false,
  api = API,
} = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nuphos-config-'))
  const file = path.join(dir, 'desktop.yaml')
  const legacy = path.join(dir, 'cli.yaml')
  const items = new Map<string, string>()
  const calls: string[] = []
  // When gated, keychain writes wait for release(), so a test can act mid-write.
  let release: () => void = () => undefined
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })
  const gate = gated ? opened : Promise.resolve()
  // The backend in use, which a test can move mid-operation.
  let current = api
  const store: TokenStore = {
    get: async (account) => {
      calls.push(`get ${account}`)
      // When gatedGet, keychain reads wait for release() as well.
      if (gatedGet) await opened

      return items.get(account) ?? null
    },
    set: async (account, token) => {
      calls.push(`set ${account}`)
      await gate
      if (failSet) throw new Error('locked')
      items.set(account, token)
    },
    delete: (account) => {
      calls.push(`delete ${account}`)
      items.delete(account)

      return Promise.resolve()
    },
  }
  const tokens: (string | null)[] = []
  const config = configFile({
    path: file,
    store,
    secure: () => secure,
    apiUrl: () => `${current}/`,
    onAccount: (_api: string, token: string | null) => tokens.push(token),
    saveBackend: () => {},
    legacyPath: legacy,
  })
  const onDisk = async (at = file) =>
    yaml.load(await fs.readFile(at, 'utf8')) as Record<string, unknown>

  const keychainWriteStarted = async () => {
    while (!calls.some((c) => c.startsWith('set'))) await new Promise(setImmediate)
  }
  const keychainReadStarted = async () => {
    while (!calls.some((c) => c.startsWith('get'))) await new Promise(setImmediate)
  }
  const moveTo = (next: string) => {
    current = next
  }

  return {
    config,
    file,
    legacy,
    items,
    calls,
    tokens,
    onDisk,
    release,
    keychainWriteStarted,
    keychainReadStarted,
    moveTo,
  }
}

test('a sign-in keeps the token in the keychain and only names it in the file', async () => {
  const h = await harness()

  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })

  assert.equal(h.items.get(ACCOUNT), 'tok-1')
  assert.deepEqual(await h.onDisk(), { api: API, keychainAccount: ACCOUNT, userInfo: USER })
  assert.equal((await fs.stat(h.file)).mode & 0o777, 0o600)
  assert.deepEqual(h.tokens, ['tok-1'])
  assert.equal((await h.config.read()).token, 'tok-1')
})

test('a plaintext token from an older client is read as it is, and moves to the keychain when saved', async () => {
  const h = await harness()

  await fs.writeFile(h.file, yaml.dump({ api: API, token: 'tok-old', userInfo: USER }))
  const text = await fs.readFile(h.file, 'utf8')
  const cfg = await h.config.read()

  assert.equal(cfg.token, 'tok-old')
  assert.equal(await fs.readFile(h.file, 'utf8'), text)
  assert.equal(h.items.size, 0)
  assert.equal(h.calls.length, 0, 'a read neither reads nor writes the keychain')
  // What the startup check does once the backend confirms the sign-in (me.ts).
  await h.config.commitIf(
    () => true,
    (save) => save(cfg),
  )
  assert.equal(h.items.get(ACCOUNT), 'tok-old')
  assert.deepEqual(await h.onDisk(), { api: API, keychainAccount: ACCOUNT, userInfo: USER })
})

test('signing out while a plaintext token moves to the keychain stays signed out', async () => {
  const h = await harness({ gated: true })

  const old = { api: API, token: 'tok-old', userInfo: USER }

  await fs.writeFile(h.file, yaml.dump(old))
  const moving = h.config.commitIf(
    () => true,
    (save) => save(old),
  )

  await h.keychainWriteStarted()
  const signingOut = h.config.write({})

  h.release()
  await Promise.all([moving, signingOut])

  assert.equal(h.items.size, 0)
  assert.deepEqual(await h.onDisk(), {})
  assert.equal(h.tokens.at(-1), null)
  assert.equal((await h.config.read()).token, undefined)
})

test('a newer sign-in while a plaintext token moves to the keychain wins', async () => {
  const h = await harness({ gated: true })
  const other = { ...USER, id: 'u9' }

  const old = { api: API, token: 'tok-old', userInfo: USER }

  await fs.writeFile(h.file, yaml.dump(old))
  const moving = h.config.commitIf(
    () => true,
    (save) => save(old),
  )

  await h.keychainWriteStarted()
  const signingIn = h.config.write({ api: API, token: 'tok-9', userInfo: other })

  h.release()
  await Promise.all([moving, signingIn])

  // The older sign-in waits as another account; the newer one is active.
  assert.deepEqual([...h.items].sort(), [
    [ACCOUNT, 'tok-old'],
    ['u9@https://api.nuphos.ai', 'tok-9'],
  ])
  assert.equal(h.tokens.at(-1), 'tok-9')
  assert.equal((await h.config.read()).token, 'tok-9')
})

test('signing out while the CLI sign-in is adopted stays signed out', async () => {
  const h = await harness({ gated: true })

  await fs.writeFile(h.legacy, yaml.dump({ api: API, token: 'tok-cli', userInfo: USER }))
  const reading = h.config.read()

  await h.keychainWriteStarted()
  const signingOut = h.config.write({})

  h.release()
  await Promise.all([reading, signingOut])

  assert.equal(h.items.size, 0)
  assert.deepEqual(await h.onDisk(), {})
  assert.equal(h.tokens.at(-1), null)
  assert.equal((await h.config.read()).token, undefined)
})

test('signing out removes the keychain item and empties the file', async () => {
  const h = await harness()

  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })
  await h.config.write({})

  assert.equal(h.items.size, 0)
  assert.deepEqual(await h.onDisk(), {})
  assert.deepEqual(h.tokens, ['tok-1', null, null])
  assert.equal((await h.config.read()).token, undefined)
})

test('a missing keychain item reads as signed out, keeping the identity', async () => {
  const h = await harness()

  await fs.writeFile(h.file, yaml.dump({ api: API, keychainAccount: ACCOUNT, userInfo: USER }))

  assert.deepEqual(await h.config.read(), { api: API, keychainAccount: ACCOUNT, userInfo: USER })
})

test('without a keychain the token stays in the file', async () => {
  const h = await harness({ secure: false })

  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })

  assert.deepEqual(await h.onDisk(), { api: API, token: 'tok-1', userInfo: USER })
  assert.deepEqual(h.calls, [])
  assert.equal((await h.config.read()).token, 'tok-1')
})

test('outside the packaged app the keychain item is never read or removed', async () => {
  const h = await harness({ secure: false })

  h.items.set(ACCOUNT, 'tok-1')
  await fs.writeFile(h.file, yaml.dump({ api: API, keychainAccount: ACCOUNT, userInfo: USER }))

  assert.deepEqual(await h.config.read(), { api: API, keychainAccount: ACCOUNT, userInfo: USER })
  await h.config.write({})
  assert.deepEqual(h.calls, [])
  assert.equal(h.items.get(ACCOUNT), 'tok-1')
})

test('a keychain that refuses the write leaves the token in the file', async () => {
  const h = await harness({ failSet: true })

  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })

  assert.deepEqual(await h.onDisk(), { api: API, token: 'tok-1', userInfo: USER })
  assert.deepEqual(h.tokens, ['tok-1'])
})

test('signing in as another user keeps the previous one signed in, waiting', async () => {
  const h = await harness()
  const other = { ...USER, id: 'u9' }

  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })
  await h.config.write({ api: API, token: 'tok-9', userInfo: other })

  assert.equal(h.items.get(ACCOUNT), 'tok-1')
  assert.equal(h.items.get('u9@https://api.nuphos.ai'), 'tok-9')
  assert.deepEqual(await h.onDisk(), {
    api: API,
    keychainAccount: 'u9@https://api.nuphos.ai',
    userInfo: other,
    accounts: [{ api: API, keychainAccount: ACCOUNT, userInfo: USER }],
  })
  assert.equal((await h.config.read()).token, 'tok-9')
})

test('the first run starts from the sign-in shared with the CLI, and takes the token out of cli.yaml', async () => {
  const h = await harness()

  await fs.writeFile(
    h.legacy,
    yaml.dump({ api: API, token: 'tok-old', user: 'Bruce', userInfo: USER }),
  )

  assert.equal((await h.config.read()).token, 'tok-old')
  assert.equal(h.items.get(ACCOUNT), 'tok-old')
  assert.deepEqual(await h.onDisk(), {
    api: API,
    keychainAccount: ACCOUNT,
    user: 'Bruce',
    userInfo: USER,
  })
  assert.deepEqual(await h.onDisk(h.legacy), { api: API, user: 'Bruce', userInfo: USER })
})

test('without a keychain the shared sign-in is copied and the CLI keeps its own', async () => {
  const h = await harness({ secure: false })

  await fs.writeFile(h.legacy, yaml.dump({ api: API, token: 'tok-old', userInfo: USER }))

  assert.equal((await h.config.read()).token, 'tok-old')
  assert.deepEqual(await h.onDisk(), { api: API, token: 'tok-old', userInfo: USER })
  assert.deepEqual(await h.onDisk(h.legacy), { api: API, token: 'tok-old', userInfo: USER })
})

// A saved sign-in is sent only to the backend saved with it; one saved with
// no backend is sent to none (mexerica/unnamed-sign-in.ts). The same holds on
// the built-in backend and on any other.
const BACKENDS = [BUILT_IN, API]
const U2 = { ...USER, id: 'u2' }
const U3 = { ...USER, id: 'u3' }

test('reading changes neither the file nor the keychain, whatever the file holds', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api })
    const file = {
      keychainAccount: OLD_ITEM,
      userInfo: USER,
      accounts: [
        { token: 'tok-old', userInfo: U2 },
        { api: OTHER, keychainAccount: 'theirs', userInfo: U3 },
      ],
    }

    h.items.set(OLD_ITEM, 'tok-item')
    h.items.set('theirs', 'tok-theirs')
    await fs.writeFile(h.file, yaml.dump(file))
    const text = await fs.readFile(h.file, 'utf8')

    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(
      (await h.config.list()).map((a) => [a.key, a.active]),
      [[`u3@${OTHER}`, false]],
    )
    assert.equal(await h.config.credentialsOf(`u1@${api}`), null)
    assert.equal(await h.config.credentialsOf(`u2@${api}`), null)
    assert.equal((await h.config.read()).token, undefined)
    assert.equal(await fs.readFile(h.file, 'utf8'), text)
    assert.deepEqual(h.calls, [], 'the keychain is neither read nor written')
    assert.deepEqual([...h.items].sort(), [
      [OLD_ITEM, 'tok-item'],
      ['theirs', 'tok-theirs'],
    ])
    assert.deepEqual(h.tokens, [])
    assert.deepEqual(await fs.readdir(path.dirname(h.file)), ['desktop.yaml'])
  }
})

test("reading leaves another backend's active account in the file as it is, only waiting here", async () => {
  const h = await harness({ api: BUILT_IN })
  const theirs = { api: OTHER, keychainAccount: 'theirs', userInfo: USER }

  h.items.set('theirs', 'tok-theirs')
  await fs.writeFile(h.file, yaml.dump(theirs))
  const text = await fs.readFile(h.file, 'utf8')

  assert.deepEqual(await h.config.read(), {})
  assert.deepEqual(
    (await h.config.list()).map((a) => [a.key, a.active]),
    [[`u1@${OTHER}`, false]],
  )
  assert.equal(await fs.readFile(h.file, 'utf8'), text)
  assert.deepEqual(h.calls, [])
  assert.deepEqual(h.tokens, [])
})

test('a sign-in saved with no backend is used on no backend', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api, secure: false })
    const file = {
      token: 'tok-old',
      userInfo: USER,
      accounts: [{ token: 'tok-old-2', userInfo: U2 }],
    }

    await fs.writeFile(h.file, yaml.dump(file))

    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(await h.config.list(), [])
    for (const key of [`u1@${api}`, `u2@${api}`, 'u1@', 'default@']) {
      assert.equal(await h.config.credentialsOf(key), null)
      await assert.rejects(h.config.switchTo(key), /not signed in on this computer/u)
      // What a failed switch falls back to: it finds nothing to remove.
      assert.equal(await h.config.forgetAccount(key), null)
    }
    assert.deepEqual(await h.onDisk(), file)
    assert.deepEqual(h.tokens, [])
  }
})

test('a new sign-in keeps the one saved with no backend as it was, in the list', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api })
    const old = { keychainAccount: OLD_ITEM, userInfo: USER }

    h.items.set(OLD_ITEM, 'tok-item')
    await fs.writeFile(h.file, yaml.dump(old))
    // The same user id as the old one: the two are still not one account.
    await h.config.write({ api, token: 'tok-new', userInfo: USER })

    assert.deepEqual(await h.onDisk(), {
      api,
      keychainAccount: `u1@${api}`,
      userInfo: USER,
      accounts: [old],
    })
    assert.equal(h.items.get(OLD_ITEM), 'tok-item')
    assert.ok(!h.calls.some((c) => c.endsWith(OLD_ITEM)), h.calls.join(', '))
    assert.deepEqual(h.tokens, ['tok-new'])
    assert.deepEqual(
      (await h.config.list()).map((a) => [a.key, a.active]),
      [[`u1@${api}`, true]],
    )
    assert.equal((await h.config.read()).token, 'tok-new')
  }
})

test('a new sign-in takes another keychain item than the one a sign-in saved with no backend names', async () => {
  const h = await harness()
  // The item an older build may have named as this build names the new one.
  const old = { keychainAccount: ACCOUNT, userInfo: USER }
  const OURS = `${ACCOUNT}#2`
  const signedIn = { api: API, keychainAccount: OURS, userInfo: USER, accounts: [old] }
  const theirsUntouched = () => {
    assert.equal(h.items.get(ACCOUNT), 'tok-item')
    assert.ok(!h.calls.some((c) => c.endsWith(` ${ACCOUNT}`)), h.calls.join(', '))
  }

  h.items.set(ACCOUNT, 'tok-item')
  await fs.writeFile(h.file, yaml.dump(old))
  await h.config.write({ api: API, token: 'tok-new', userInfo: USER })

  // Into the keychain under the next name, which the file records; never into the file.
  assert.deepEqual(await h.onDisk(), signedIn)
  assert.equal(h.items.get(OURS), 'tok-new')
  // Read back from that item, and known by the same key as before.
  assert.equal((await h.config.read()).token, 'tok-new')
  assert.deepEqual(
    (await h.config.list()).map((a) => [a.key, a.active]),
    [[ACCOUNT, true]],
  )
  theirsUntouched()

  // Signed in again: the same item, updated in place.
  await h.config.write({ api: API, token: 'tok-newer', userInfo: USER })
  assert.deepEqual(await h.onDisk(), signedIn)
  assert.equal(h.items.get(OURS), 'tok-newer')
  assert.deepEqual(h.calls.slice(-1), [`set ${OURS}`])
  // Signed out: its item goes, and the old one stays.
  assert.deepEqual(await h.config.signOut(), { api: API, token: 'tok-newer' })
  assert.deepEqual(await h.onDisk(), { accounts: [old] })
  assert.equal(h.items.has(OURS), false)
  theirsUntouched()
})

test('without a keychain a new sign-in stays in the file, whatever item one saved with no backend names', async () => {
  const h = await harness({ secure: false })
  const old = { keychainAccount: ACCOUNT, userInfo: USER }

  await fs.writeFile(h.file, yaml.dump(old))
  await h.config.write({ api: API, token: 'tok-new', userInfo: USER })

  assert.deepEqual(await h.onDisk(), {
    api: API,
    token: 'tok-new',
    userInfo: USER,
    accounts: [old],
  })
  assert.deepEqual(h.calls, [])
})

test('a sign-in whose backend is blank or not an http(s) URL is used on no backend, and stays as it is', async () => {
  for (const none of ['', '  ', 'api.nuphos.ai', 'ftp://nuphos.example.com', 'file:///etc/hosts']) {
    const h = await harness()
    const top = { api: none, keychainAccount: OLD_ITEM, userInfo: USER }
    const listed = { api: none, token: 'tok-old', userInfo: U2 }
    const stays = { accounts: [listed, top] }

    h.items.set(OLD_ITEM, 'tok-item')
    await fs.writeFile(h.file, yaml.dump({ ...top, accounts: [listed] }))

    // Not listed, not selected, and its keychain item is not opened.
    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(await h.config.list(), [])
    for (const key of [`u1@${none}`, `u2@${none}`, `u1@${API}`, `u2@${API}`]) {
      assert.equal(await h.config.credentialsOf(key), null)
      await assert.rejects(h.config.switchTo(key), /not signed in on this computer/u)
      assert.equal(await h.config.forgetAccount(key), null)
    }
    assert.deepEqual(await h.onDisk(), { ...top, accounts: [listed] }, 'reading changes nothing')
    // Signing out ends nothing; a write keeps both as they are, and the item.
    assert.equal(await h.config.signOut(), null)
    assert.deepEqual(await h.config.forgetAll(), [])
    assert.deepEqual(await h.onDisk(), stays)
    await h.config.write({ api: API, token: 'tok-new', userInfo: USER })
    assert.deepEqual(await h.onDisk(), {
      api: API,
      keychainAccount: ACCOUNT,
      userInfo: USER,
      ...stays,
    })
    assert.deepEqual(
      (await h.config.list()).map((a) => a.key),
      [ACCOUNT],
    )
    assert.equal(h.items.get(OLD_ITEM), 'tok-item')
    assert.ok(!h.calls.some((c) => c.endsWith(OLD_ITEM)), h.calls.join(', '))
    // The old token never became the one in use.
    assert.deepEqual(h.tokens.filter(Boolean), ['tok-new'])
  }
})

test('an account that shares its keychain item with a sign-in saved with no backend is neither read nor ended', async () => {
  for (const api of [API, OTHER]) {
    const h = await harness({ api })
    // `alex` is the file's active account and `kim` waits; each names its
    // backend, and an item a sign-in saved with no backend names too.
    const alex = { api: API, keychainAccount: 'shared', userInfo: USER }
    const kim = { api: OTHER, keychainAccount: 'shared-2', userInfo: U2 }
    const old = { keychainAccount: 'shared' }
    const blank = { api: '', keychainAccount: 'shared-2' }
    const stays = { accounts: [kim, old, blank, alex] }

    h.items.set('shared', 'tok-shared')
    h.items.set('shared-2', 'tok-shared-2')
    await fs.writeFile(h.file, yaml.dump({ ...alex, accounts: [kim, old, blank] }))

    // Signed out, and not among the accounts: it takes a new sign-in.
    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(await h.config.list(), [])
    for (const key of [ACCOUNT, `u2@${OTHER}`]) {
      assert.equal(await h.config.credentialsOf(key), null)
      await assert.rejects(h.config.switchTo(key), /not signed in on this computer/u)
      assert.equal(await h.config.forgetAccount(key), null)
    }
    assert.deepEqual(await h.onDisk(), { ...alex, accounts: [kim, old, blank] })
    // No token is handed back to end on a backend, and no record is dropped.
    assert.equal(await h.config.signOut(), null)
    assert.deepEqual(await h.config.forgetAll(), [])
    assert.deepEqual(await h.onDisk(), stays)
    assert.deepEqual(h.calls, [], 'the keychain is never asked')

    // The new sign-in is its own account, with its own item.
    await h.config.write({ api, token: 'tok-new', userInfo: USER })
    assert.deepEqual(await h.onDisk(), {
      api,
      keychainAccount: `u1@${api}`,
      userInfo: USER,
      ...stays,
    })
    assert.equal((await h.config.read()).token, 'tok-new')
    assert.deepEqual(await h.config.forgetAll(), [{ api, token: 'tok-new' }])
    assert.deepEqual(await h.onDisk(), stays)
    assert.deepEqual(
      [h.items.get('shared'), h.items.get('shared-2')],
      ['tok-shared', 'tok-shared-2'],
    )
    assert.ok(!h.calls.some((c) => /shared/u.test(c)), h.calls.join(', '))
  }
})

test('signing out neither ends nor drops a sign-in saved with no backend', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api })
    const old = { keychainAccount: OLD_ITEM, userInfo: USER }
    const waitingOld = { token: 'tok-old', userInfo: U2 }

    h.items.set(OLD_ITEM, 'tok-item')
    await fs.writeFile(h.file, yaml.dump({ ...old, accounts: [waitingOld] }))

    assert.equal(await h.config.signOut(), null)
    assert.deepEqual(await h.onDisk(), { accounts: [waitingOld, old] })
    assert.deepEqual(await h.config.forgetAll(), [])
    assert.deepEqual(await h.onDisk(), { accounts: [waitingOld, old] })
    assert.equal(h.calls.length, 0, 'their keychain item is neither read nor removed')
    assert.equal(h.items.get(OLD_ITEM), 'tok-item')

    // With an account of this backend signed in, only that one is ended.
    await h.config.write({ api, token: 'tok-new', userInfo: USER })
    assert.deepEqual(await h.config.signOut(), { api, token: 'tok-new' })
    assert.deepEqual(await h.onDisk(), { accounts: [waitingOld, old] })
    await h.config.write({ api, token: 'tok-newer', userInfo: USER })
    assert.deepEqual(await h.config.forgetAll(), [{ api, token: 'tok-newer' }])
    assert.deepEqual(await h.onDisk(), { accounts: [waitingOld, old] })
    assert.equal(h.items.get(OLD_ITEM), 'tok-item')
    assert.ok(!h.calls.some((c) => c.endsWith(OLD_ITEM)), h.calls.join(', '))
  }
})

test('a token saved for one backend is never paired with the backend in use', async () => {
  const h = await harness({ api: BUILT_IN, secure: false })
  const a = { api: API, token: 'tok-a', userInfo: USER }
  const c = { api: OTHER, token: 'tok-c', userInfo: U2 }

  await fs.writeFile(h.file, yaml.dump({ ...a, accounts: [c] }))

  // Not this backend's sign-in: nothing reads it as the one in use.
  assert.deepEqual(await h.config.read(), {})
  assert.deepEqual(h.tokens, [])
  // What a link's lookup asks with (main/account-for-link.ts), and where.
  assert.deepEqual(await h.config.credentialsOf(`u1@${API}`), { api: API, token: 'tok-a' })
  assert.deepEqual(await h.config.credentialsOf(`u2@${OTHER}`), { api: OTHER, token: 'tok-c' })
  assert.equal(await h.config.credentialsOf(`u1@${BUILT_IN}`), null)
  // What a sign-out ends, and where: nothing here, each account on its own backend.
  assert.equal(await h.config.signOut(), null)
  assert.deepEqual(await h.onDisk(), { accounts: [c, a] })
  assert.deepEqual(await h.config.forgetAccount(`u2@${OTHER}`), { api: OTHER, token: 'tok-c' })
  assert.deepEqual(await h.config.forgetAll(), [{ api: API, token: 'tok-a' }])
  assert.deepEqual(await h.onDisk(), {})
})

test('moving to another backend while the keychain is read does not change the pair', async () => {
  const a = { api: API, keychainAccount: ACCOUNT, userInfo: USER }
  const c = { api: OTHER, keychainAccount: 'theirs', userInfo: U2 }
  const start = async () => {
    const h = await harness({ gatedGet: true })

    h.items.set(ACCOUNT, 'tok-a')
    h.items.set('theirs', 'tok-c')
    await fs.writeFile(h.file, yaml.dump({ ...a, accounts: [c] }))

    return h
  }
  // The backend moves once the operation is at the keychain, then the read answers.
  const moved = async <T>(h: Awaited<ReturnType<typeof start>>, operation: Promise<T>) => {
    await h.keychainReadStarted()
    h.moveTo(BUILT_IN)
    h.release()

    return operation
  }
  let h = await start()

  assert.deepEqual(await moved(h, h.config.credentialsOf(`u2@${OTHER}`)), {
    api: OTHER,
    token: 'tok-c',
  })
  h = await start()
  assert.deepEqual(await moved(h, h.config.read()), { ...a, token: 'tok-a' })
  h = await start()
  assert.deepEqual(await moved(h, h.config.signOut()), { api: API, token: 'tok-a' })
  assert.deepEqual(await h.onDisk(), { accounts: [c] })
  h = await start()
  assert.deepEqual(await moved(h, h.config.forgetAccount(`u2@${OTHER}`)), {
    api: OTHER,
    token: 'tok-c',
  })
  h = await start()
  assert.deepEqual(await moved(h, h.config.forgetAll()), [
    { api: API, token: 'tok-a' },
    { api: OTHER, token: 'tok-c' },
  ])
})

test('a sign-in that names the backend in use is used there', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api, secure: false })

    await fs.writeFile(h.file, yaml.dump({ api, token: 'tok-1', userInfo: USER }))

    assert.equal((await h.config.read()).token, 'tok-1')
  }
})

test('no backend starts from a CLI sign-in saved with no backend', async () => {
  for (const api of BACKENDS) {
    const h = await harness({ api })

    await fs.writeFile(h.legacy, yaml.dump({ token: 'tok-old', userInfo: USER }))

    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(await h.onDisk(h.legacy), { token: 'tok-old', userInfo: USER })
    assert.deepEqual(await fs.readdir(path.dirname(h.file)), ['cli.yaml'])
    assert.deepEqual(h.calls, [])
    assert.deepEqual(h.tokens, [])
  }
})

test('no backend starts from a CLI sign-in whose backend is not an http(s) URL, or whose keychain item is shared', async () => {
  const shared = { keychainAccount: 'shared' }

  for (const legacy of [
    { api: '', token: 'tok-old', userInfo: USER },
    { api: 'ftp://nuphos.example.com', token: 'tok-old', userInfo: USER },
    { api: API, token: 'tok-old', keychainAccount: 'shared', userInfo: USER, accounts: [shared] },
  ]) {
    const h = await harness()

    await fs.writeFile(h.legacy, yaml.dump(legacy))

    assert.equal((await h.config.read()).token, undefined)
    assert.deepEqual(await h.onDisk(h.legacy), legacy)
    assert.deepEqual(await fs.readdir(path.dirname(h.file)), ['cli.yaml'])
    assert.deepEqual(h.calls, [])
    assert.deepEqual(h.tokens, [])
  }
})

test('a CLI sign-in another backend issued is not taken', async () => {
  const h = await harness()
  const theirs = { api: 'https://nuphos.example.com', token: 'tok-self', userInfo: USER }

  await fs.writeFile(h.legacy, yaml.dump(theirs))

  assert.equal((await h.config.read()).token, undefined)
  assert.deepEqual(await h.onDisk(h.legacy), theirs)
  assert.deepEqual(h.calls, [])

  await fs.writeFile(h.legacy, yaml.dump({ ...theirs, api: `${API}/` }))

  assert.equal((await h.config.read()).token, 'tok-self')
})

test('signing out of the app does not pick the CLI sign-in up again', async () => {
  const h = await harness({ secure: false })

  await fs.writeFile(h.legacy, yaml.dump({ api: API, token: 'tok-cli', userInfo: USER }))
  await h.config.read()
  await h.config.write({})

  assert.equal((await h.config.read()).token, undefined)
  assert.equal((await h.onDisk(h.legacy)).token, 'tok-cli')
})

test('an item this app did not make is replaced, not reused', async () => {
  const h = await harness()

  h.items.set(ACCOUNT, 'planted')
  await h.config.write({ api: API, token: 'tok-1', userInfo: USER })
  await h.config.write({ api: API, token: 'tok-2', userInfo: USER })

  assert.deepEqual(
    h.calls.filter((c) => c.startsWith('delete')),
    [`delete ${ACCOUNT}`],
  )
  assert.equal(h.items.get(ACCOUNT), 'tok-2')
})

test('only the packaged app keeps the token in the credential store, on macOS, Windows and Linux', () => {
  const electron = { versions: { ...process.versions, electron: '40.0.0' } }

  assert.equal(secureStorageEnabled('darwin', electron), true)
  assert.equal(secureStorageEnabled('darwin', { ...electron, defaultApp: true }), false)
  assert.equal(secureStorageEnabled('darwin', { versions: process.versions }), false)
  assert.equal(secureStorageEnabled('linux', electron), true)
  assert.equal(secureStorageEnabled('win32', electron), true)
  assert.equal(secureStorageEnabled('win32', { ...electron, defaultApp: true }), false)
  assert.equal(secureStorageEnabled('linux', { versions: process.versions }), false)
  assert.equal(secureStorageEnabled('freebsd', electron), false)
})
