import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

import { piConnections } from '../pi-connections.ts'
import { pairedWith, piHome } from '../pi-pair.ts'

import { chooseVisibility, observeModels, writeModelVisibility } from './model-visibility.ts'
import { config, setup } from './test-host.ts'

const { selectionCatalog } = await import('./catalog.ts')
const { piReport } = await import('./catalog-pi.ts')
const signal = new AbortController().signal
const KEY = 'fictional-key'
const baseUrl = 'http://127.0.0.1:9/v1'
const value = {
  baseUrl,
  models: [config.model, 'other', 'third'],
  type: config.protocol,
  apiKey: KEY,
}

test('the report names Pi’s connection only while both hold the same key at the same address', async (t) => {
  const fixtures = setup(t)
  const dataDir = path.join(fixtures.root, 'data')
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    modelList: () => true,
    piConnection: pairedWith(dataDir),
    notify: t.mock.fn(),
  })
  const pi = piConnections(piHome(dataDir, 'owner'), async () => {
    await catalog.refresh()
  })
  const reported = () => catalog.status().mexericaEngine?.profiles[0]
  const row = await catalog.connect({ card: 'other', label: 'Mine', value }, config.model)

  assert.equal(reported()?.piConnection, undefined)
  const models = { id: row.instanceId, signal, managedModels: async () => [] }

  await catalog.models({ ...models, action: { showNew: true, visible: [config.model, 'other'] } })
  assert.deepEqual(reported()?.hiddenModels, ['third'])
  const before = [...fixtures.store.entries()]
  const copyable = await catalog.copyable(row.instanceId)

  assert.deepEqual(copyable.models, [config.model, 'other'])
  assert.deepEqual(copyable.available, [config.model, 'other', 'third'])
  await pi.copy(copyable, [], signal)
  const [{ id, name, models: count }] = pi.list()

  assert.equal(name, row.label)
  assert.equal(count, 2)
  assert.equal(reported()?.piConnection, id)
  // The connection the Agent returns to is left exactly as it was.
  assert.deepEqual([...fixtures.store.entries()], before)
  assert.doesNotMatch(JSON.stringify([catalog.status(), catalog.current(), pi.list()]), /fictional/)

  await catalog.connect(
    {
      card: 'other',
      label: 'Mine',
      instanceId: row.instanceId,
      value: { ...value, apiKey: 'another-account' },
    },
    config.model,
  )
  assert.equal(reported()?.piConnection, undefined)
  await catalog.connect(
    { card: 'other', label: 'Mine', instanceId: row.instanceId, value },
    config.model,
  )
  assert.equal(reported()?.piConnection, id)
  await pi.remove(id)
  assert.equal(reported()?.piConnection, undefined)
  assert.equal(reported()?.ready, true)
})

test('Mexerica AI and an unknown connection have no key to copy', async (t) => {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: t.mock.fn(),
  })

  await assert.rejects(catalog.copyable(fixtures.id))
})

test('the Mexerica AI routes a person hid are reported, for Pi to leave out too', async (t) => {
  const folder = setup(t).root
  const seen = observeModels({ showNew: true, seen: [], available: [] }, ['fast', 'slow'])
  const managed = { kind: 'managed', model: 'fast' } as Parameters<typeof piReport>[1]
  const report = { owner: 'owner', list: true }

  writeModelVisibility(folder, seen)
  assert.deepEqual(await piReport(folder, managed, report), {})
  writeModelVisibility(folder, chooseVisibility(seen, { visible: ['fast'], showNew: true }))
  assert.deepEqual(await piReport(folder, managed, report), { hiddenModels: ['slow'] })
})
