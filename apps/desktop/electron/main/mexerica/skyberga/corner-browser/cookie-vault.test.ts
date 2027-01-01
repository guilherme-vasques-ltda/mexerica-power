import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cookieToRestore } from './cookie-admission.ts'
import { createCookieVault } from './cookie-vault.ts'
import type { CookieSeal } from './cookie-vault.ts'
import type { Cookie } from 'electron'

const a = { account: 'test-a', server: 'https://example.org' }
const b = { account: 'test-b', server: 'https://example.org' }
const c = { account: 'test-a', server: 'https://example.net' }
const data: Cookie = {
  name: 'demo',
  value: 'fictional-cookie-marker',
  domain: 'example.org',
  hostOnly: true,
  path: '/page',
  secure: true,
  httpOnly: true,
  sameSite: 'unspecified',
  session: false,
  expirationDate: 120,
}
const cookie = cookieToRestore(data, false, 100)!
const snapshot = async () => [cookie]
const live = new AbortController().signal

async function setup(t: { after: (cleanup: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'corner-vault-'))
  const entries = new Map<string, string>()
  const seal: CookieSeal = {
    async seal(plain) {
      const opaque = randomBytes(32)

      entries.set(opaque.toString('hex'), plain)

      return opaque
    },
    async open(opaque) {
      return entries.get(opaque.toString('hex')) ?? null
    },
  }
  const path = async (suffix: string) => {
    const file = (await readdir(root)).find((name) => name.endsWith(suffix))

    assert.ok(file)

    return join(root, file)
  }

  t.after(() => rm(root, { recursive: true, force: true }))

  return { root, seal, path, vault: createCookieVault(root, seal) }
}

test('cookie admission cannot widen scope or convert session, expired or partitioned cookies', () => {
  const domain = cookieToRestore({ ...data, domain: '.example.org', hostOnly: false }, false, 100)

  assert.equal(cookie.domain, undefined)
  assert.equal(cookie.path, '/page')
  assert.equal(cookie.secure, true)
  assert.equal(cookie.httpOnly, true)
  assert.equal(cookie.sameSite, 'unspecified')
  assert.equal(domain?.domain, '.example.org')
  assert.equal(cookieToRestore(data, true, 100), null)
  assert.equal(cookieToRestore(data, undefined, 100), null)
  assert.equal(cookieToRestore(data, false, 120), null)
  assert.equal(cookieToRestore({ ...data, session: true }, false, 100), null)
})

test('only opaque bytes are written; copied files cannot switch account or server', async (t) => {
  for (const other of [b, c]) {
    const { root, vault, path, seal } = await setup(t)

    assert.ok(await vault.save(a, null, snapshot, live))
    assert.deepEqual((await vault.open(a, live))?.cookies, [cookie])
    const original = await path('.sealed')
    const originalGeneration = await path('.generation')
    const file = await readFile(original)

    assert.notEqual(file.includes(data.value), true)
    assert.ok(await vault.save(other, null, snapshot, live))
    const files = (await readdir(root)).map((name) => join(root, name))
    const moved = files.find((name) => name.endsWith('.sealed') && name !== original)!
    const movedGeneration = files.find(
      (name) => name.endsWith('.generation') && name !== originalGeneration,
    )!

    await copyFile(original, moved)
    await copyFile(originalGeneration, movedGeneration)
    assert.deepEqual((await createCookieVault(root, seal).open(other, live))?.cookies, [])
  }
})

test('erase invalidates a delayed write and an old file left behind by a crash', async (t) => {
  const { root, seal, path, vault } = await setup(t)
  const oldGeneration = await vault.save(a, null, snapshot, live)

  assert.ok(oldGeneration)
  const sealed = await path('.sealed')
  const backup = join(root, 'simulated-interrupted-cleanup')

  await copyFile(sealed, backup)
  await vault.erase(a)
  assert.equal(await vault.save(a, oldGeneration, snapshot, live), null)
  await copyFile(backup, sealed)
  assert.deepEqual((await createCookieVault(root, seal).open(a, live))?.cookies, [])
})

test('an unavailable key never creates a new file and never overwrites existing entries', async (t) => {
  const { root, seal, path, vault } = await setup(t)
  const deny = createCookieVault(root, { seal: async () => null, open: async () => null })

  assert.equal(await deny.save(a, null, snapshot, live), null)
  assert.deepEqual(await readdir(root), [])
  const generation = await vault.save(a, null, snapshot, live)
  const file = await path('.sealed')
  const before = await readFile(file)

  assert.equal(await deny.open(a, live), null)
  assert.equal(await deny.save(a, generation, snapshot, live), null)
  assert.deepEqual(await readFile(file), before)
  assert.deepEqual((await createCookieVault(root, seal).open(a, live))?.cookies, [cookie])
})

test('opening as one account removes what another one left behind', async (t) => {
  const { root, seal, vault } = await setup(t)
  const kept = await vault.save(a, null, snapshot, live)

  await vault.save(b, null, snapshot, live)
  await vault.keepOnly(a)
  assert.equal((await readdir(root)).length, 2)
  assert.deepEqual(await vault.open(a, live), { generation: kept, cookies: [cookie] })
  assert.deepEqual((await createCookieVault(root, seal).open(b, live))?.cookies, [])
})
