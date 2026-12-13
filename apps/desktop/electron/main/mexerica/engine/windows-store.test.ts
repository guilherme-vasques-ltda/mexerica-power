import assert from 'node:assert/strict'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'
import { engineKeyStore } from './windows-store.ts'

import type { KeyStore } from '../compatible-connection.ts'

const { selectionCatalog } = await import('./catalog.ts')
const { EngineHost } = await import('./host.ts')

function limitedStore() {
  const values = new Map<string, string>()
  const store: KeyStore = {
    get: (name) => Promise.resolve(values.get(name) ?? null),
    set: async (name, value) => {
      if (Buffer.byteLength(value, 'utf16le') > 2560) throw new Error('Item too large')
      values.set(name, value)
    },
    delete: (name) => Promise.resolve(values.delete(name)),
  }

  return { values, store }
}

test('Windows can save, reload and remove a card with a long list of models', async (t) => {
  const { root, file, identity } = setup(t)
  const { store, values } = limitedStore()
  const keys = engineKeyStore(store, 'win32')
  const options = { root, file, keys, identity: () => identity }
  const host = new EngineHost(options)

  t.after(() => host.close())
  const catalog = selectionCatalog({ ...options, host, notify: () => undefined })
  const models = Array.from({ length: 50 }, (_, i) => 'example-model-'.repeat(4) + String(i))
  const value = { apiKey: 'fictional', type: config.protocol, baseUrl: config.baseUrl, models }
  const row = await catalog.connect({ card: 'other', label: 'Modelos', value }, models[0])

  assert.equal(row.ready, true)
  catalog.reset()
  assert.deepEqual((await catalog.refresh()).profiles, [row])
  await catalog.remove(row.instanceId)
  assert.deepEqual([...values.values()], ['[]'])
})

test('large catalogs survive a restart and an interrupted replacement', async () => {
  const { store, values } = limitedStore()
  const keys = engineKeyStore(store, 'win32')
  const rows = Array.from({ length: 20 }, (_, i) => ({ label: '🌱'.repeat(48), id: i }))
  const value = JSON.stringify(rows)

  assert.equal(engineKeyStore(store, 'linux'), store)
  assert.equal(engineKeyStore(store, 'darwin'), store)
  await keys.set('catalog', value)
  assert.equal(await engineKeyStore(store, 'win32').get('catalog'), value)
  const before = new Map(values)
  const failing = engineKeyStore(
    {
      ...store,
      set: async (name, data) => {
        if (name === 'catalog') throw new Error('Store locked')
        await store.set(name, data)
      },
    },
    'win32',
  )

  await assert.rejects(failing.set('catalog', `${value} `))
  assert.deepEqual(values, before)
  assert.equal(await keys.get('catalog'), value)
  await keys.set('catalog', '[]')
  assert.deepEqual([...values], [['catalog', '[]']])
})

test('incomplete or modified parts never yield a partial connection', async () => {
  const { store, values } = limitedStore()
  const keys = engineKeyStore(store, 'win32')
  const value = JSON.stringify({ key: 'fictional'.repeat(400) })

  await keys.set('connection', value)
  const name = [...values.keys()].find((item) => item.startsWith('connection.'))

  assert.ok(name)
  assert.equal(
    [...values.values()].some((item) => item.includes('fictional')),
    false,
  )
  const original = values.get(name)

  assert.ok(original)
  values.set(name, (original[0] === 'A' ? 'B' : 'A') + original.slice(1))
  await assert.rejects(keys.get('connection'))
  values.delete(name)
  await assert.rejects(keys.get('connection'))
  await keys.delete('connection')
  assert.equal(values.size, 0)
})

test('a damaged root cannot be read but can be revoked or replaced', async () => {
  const { store, values } = limitedStore()
  const keys = engineKeyStore(store, 'win32')

  values.set('profile', 'engine-parts-v1:broken')
  await assert.rejects(keys.get('profile'))
  await keys.delete('profile')
  assert.equal(await keys.get('profile'), null)
  values.set('profile', 'engine-parts-v1:broken')
  await keys.set('profile', '[]')
  assert.equal(await keys.get('profile'), '[]')
})
