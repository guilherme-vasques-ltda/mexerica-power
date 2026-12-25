import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { credentialAccount } from './store.ts'
import { FAKE, input, SCOPE_A, setup } from './fixture.ts'

describe('authorized credentials', () => {
  const fresh = () => {
    const ctx = setup()

    ctx.dirs.path = mkdtempSync(path.join(os.tmpdir(), 'mexerica-cred-store-'))

    return ctx
  }

  it('keeps the value in the credential store and only rules in the file', async () => {
    const { store, keys, dirs } = fresh()

    await store.save(input())
    const file =
      readdirSync(dirs.path)
        .map((name) => path.join(dirs.path, name))
        .find((name) => name.endsWith('.json')) ?? ''

    const item = JSON.parse(
      keys.items.get(credentialAccount(SCOPE_A, 'BILLING_API')) ?? '{}',
    ) as Record<string, unknown>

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
    assert.equal(store.list().find((item) => item.name === 'BILLING_API')?.pathPrefix, '/v2')
    await store.setActive('BILLING_API', false)
    assert.equal(store.list().find((item) => item.name === 'BILLING_API')?.active, false)
    await store.save(input({ value: undefined }))
    assert.equal(store.list().find((item) => item.name === 'BILLING_API')?.active, false)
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

  it('shows another account nothing, and lets it change nothing', async () => {
    const { store, scope, dirs } = fresh()

    await store.save(input())
    scope.current = 'user-b@https://api.exemplo.test'
    assert.deepEqual(store.list(), [])
    assert.equal(await store.readBound('BILLING_API'), null)
    await assert.rejects(store.setActive('BILLING_API', false))
    await store.remove('BILLING_API')
    await assert.rejects(store.save(input({ value: undefined })))
    await store.save(input({ value: 'another-fake-value-9876543210' }))
    scope.current = SCOPE_A
    assert.equal((await store.readBound('BILLING_API'))?.value, FAKE)
    assert.equal(store.list().find((item) => item.name === 'BILLING_API')?.active, true)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('refuses the same account on another server', async () => {
    const { store, scope, dirs } = fresh()

    await store.save(input())
    scope.current = 'user-a@https://api.outro.test'
    assert.deepEqual(store.list(), [])
    assert.equal(await store.readBound('BILLING_API'), null)
    await assert.rejects(store.setActive('BILLING_API', false))
    await store.remove('BILLING_API')
    scope.current = SCOPE_A
    assert.equal((await store.readBound('BILLING_API'))?.value, FAKE)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('refuses everything while no one is signed in', async () => {
    const { store, scope, dirs } = fresh()

    await store.save(input())
    scope.current = null
    assert.deepEqual(store.list(), [])
    assert.equal(await store.readBound('BILLING_API'), null)
    await assert.rejects(store.save(input()))
    await assert.rejects(store.setActive('BILLING_API', false))
    await assert.rejects(store.remove('BILLING_API'))
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('never adopts an entry made without a binding', async () => {
    const { store, keys, dirs } = fresh()
    const { value, ...rules } = { ...input(), active: true }

    writeFileSync(path.join(dirs.path, 'agent-credentials.json'), JSON.stringify([rules]))
    keys.items.set('agent-credential-v1.BILLING_API', JSON.stringify({ ...rules, value: FAKE }))
    keys.items.set(
      credentialAccount(SCOPE_A, 'BILLING_API'),
      JSON.stringify({ ...rules, value: FAKE }),
    )
    assert.ok(value)
    assert.deepEqual(store.list(), [])
    assert.equal(await store.readBound('BILLING_API'), null)
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('serves a rotated value on the next read, in the same account and server', async () => {
    const { store, dirs } = fresh()

    await store.save(input())
    await store.save(input({ value: 'rotated-fake-value-0987654321' }))
    assert.equal((await store.readBound('BILLING_API'))?.value, 'rotated-fake-value-0987654321')
    rmSync(dirs.path, { recursive: true, force: true })
  })

  it('drops what was queued in one account once another is signed in', async () => {
    const { store, keys, scope, dirs } = fresh()
    const SCOPE_B = 'user-b@https://api.exemplo.test'

    scope.current = SCOPE_B
    await store.save(input())
    scope.current = SCOPE_A
    await store.save(input())
    const ofB = keys.items.get(credentialAccount(SCOPE_B, 'BILLING_API'))
    const set = keys.set
    let open = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })

    keys.set = async (account, key) => {
      await gate
      await set(account, key)
    }
    const running = store.save(input({ name: 'FIRST_API' }))
    const queued = [
      store.save(input({ name: 'SECOND_API' })),
      store.setActive('BILLING_API', false),
      store.remove('BILLING_API'),
    ]
    const settled = Promise.allSettled(queued)

    await new Promise((resolve) => setImmediate(resolve))
    scope.current = SCOPE_B
    open()
    await running
    assert.deepEqual(
      (await settled).map((one) => one.status),
      ['rejected', 'rejected', 'rejected'],
    )
    assert.ok(keys.items.has(credentialAccount(SCOPE_A, 'FIRST_API')))
    assert.equal(keys.items.has(credentialAccount(SCOPE_B, 'SECOND_API')), false)
    assert.equal(keys.items.get(credentialAccount(SCOPE_B, 'BILLING_API')), ofB)
    rmSync(dirs.path, { recursive: true, force: true })
  })
})
