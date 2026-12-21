import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { credentialAccount } from './store.ts'
import { FAKE, input, setup } from './fixture.ts'

describe('authorized credentials', () => {
  const fresh = () => {
    const ctx = setup()

    ctx.dirs.path = mkdtempSync(path.join(os.tmpdir(), 'mexerica-cred-store-'))

    return ctx
  }

  it('keeps the value in the credential store and only rules in the file', async () => {
    const { store, keys, dirs } = fresh()

    await store.save(input())
    const file = path.join(dirs.path, 'agent-credentials.json')

    const item = JSON.parse(keys.items.get(credentialAccount('BILLING_API')) ?? '{}') as Record<
      string,
      unknown
    >

    assert.equal(item.value, FAKE)
    assert.equal(item.origin, 'https://api.exemplo.com')
    assert.ok(!readFileSync(file, 'utf8').includes(FAKE))
    assert.ok(!JSON.stringify(store.list()).includes(FAKE))
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('refuses names, destinations, scope and values that are not allowed', async () => {
    const { store, dirs } = fresh()
    const bad = [
      { name: 'lower' },
      { name: '1ABC' },
      { name: `A${'B'.repeat(64)}` },
      { origin: 'http://api.exemplo.com' },
      { origin: 'https://*.exemplo.com' },
      { origin: 'https://127.0.0.1' },
      { origin: 'https://localhost' },
      { origin: 'https://10.0.0.5' },
      { origin: 'https://service.internal' },
      { origin: 'https://api.exemplo.com/v1' },
      { origin: 'https://user:pass@api.exemplo.com' },
      { methods: [] },
      { methods: ['TRACE'] },
      { pathPrefix: 'v1' },
      { pathPrefix: '/v1/../x' },
      { pathPrefix: '//x' },
      { delivery: { kind: 'header', name: 'Cookie' } },
      { delivery: { kind: 'header', name: 'bad name' } },
      { value: 'short' },
      { value: 'has space inside value' },
    ]

    for (const extra of bad)
      await assert.rejects(store.save(input(extra as never)), Error, JSON.stringify(extra))
    assert.deepEqual(store.list(), [])
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('changes the rules without the value, but a new one needs it', async () => {
    const { store, dirs } = fresh()

    await assert.rejects(store.save(input({ value: undefined })))
    await store.save(input())
    await store.save(input({ value: undefined, pathPrefix: '/v2' }))
    assert.equal(store.find('BILLING_API')?.pathPrefix, '/v2')
    await store.setActive('BILLING_API', false)
    assert.equal(store.find('BILLING_API')?.active, false)
    await store.save(input({ value: undefined }))
    assert.equal(store.find('BILLING_API')?.active, false)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('removes the value and the entry, and keeps the entry when the store will not delete', async () => {
    const { store, keys, dirs } = fresh()

    await store.save(input())
    const real = keys.delete

    keys.delete = () => Promise.reject(new Error('locked'))
    await assert.rejects(store.remove('BILLING_API'))
    assert.equal(store.list().length, 1)
    keys.delete = real
    await store.remove('BILLING_API')
    assert.equal(store.list().length, 0)
    assert.equal(keys.items.size, 0)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('keeps the final state right when a removal comes during an activation', async () => {
    const { store, keys, dirs } = fresh()

    await store.save(input())
    const real = keys.set

    keys.set = async (account, key) => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      await real(account, key)
    }
    await Promise.all([store.setActive('BILLING_API', false), store.remove('BILLING_API')])
    assert.equal(store.list().length, 0)
    assert.equal(keys.items.size, 0)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('keeps both entries when a new one is saved during an activation', async () => {
    const { store, keys, dirs } = fresh()

    await store.save(input())
    const real = keys.set

    keys.set = async (account, key) => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      await real(account, key)
    }
    await Promise.all([
      store.setActive('BILLING_API', false),
      store.save(input({ name: 'OTHER_API' })),
    ])
    assert.deepEqual(
      store
        .list()
        .map((item) => [item.name, item.active])
        .sort(),
      [
        ['BILLING_API', false],
        ['OTHER_API', true],
      ],
    )
    rmSync(dirs.path, { recursive: true, force: true })
  })
})
