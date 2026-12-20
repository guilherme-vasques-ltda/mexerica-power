import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { unlinkSync } from 'node:fs'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'

import type { ImageConnections } from '../image-connections.ts'
import type { TestContext } from 'node:test'

const { selectionCatalog } = await import('./catalog.ts')
const key = 'fixture-image-provider'
const card = {
  card: 'other' as const,
  label: 'Studio',
  value: {
    baseUrl: config.baseUrl,
    models: [config.model, 'image-model'],
    type: config.protocol,
    apiKey: key,
  },
}

function fixture(t: TestContext) {
  const fixtures = setup(t, {
    cards: {
      bind: (_, sourceInstanceId, model) => ({ kind: 'card', ref: 'ref', sourceInstanceId, model }),
      resolve: () => ({ ...config, key: async () => key }),
    },
  })
  const { identity } = fixtures
  const changed = t.mock.fn()
  const connections: ImageConnections = { changed }
  const catalog = selectionCatalog({
    ...fixtures,
    connections,
    identity: () => identity,
    notify: () => {},
  })
  const list = (owner = identity.owner, api = identity.server) =>
    connections.list?.(owner, api) ?? []

  return { ...fixtures, changed, catalog, list }
}

test('direct cards expose the saved image model choices only in the current host session', async (t) => {
  const { catalog, list, identity, file, changed } = fixture(t)
  const row = await catalog.connect(card, config.model)
  const [image] = list()

  assert.deepEqual(image.models, card.value.models)
  assert.equal(image.name, card.label)
  assert.equal(await image.readKey(), key)
  assert.ok(!JSON.stringify([image, row, catalog.status(), catalog.current()]).includes(key))
  assert.deepEqual(list('other'), [])
  assert.deepEqual(list(identity.owner, 'https://other.invalid'), [])
  const revision = image.revision

  catalog.reset()
  assert.deepEqual(list(), [])
  assert.equal(await image.readKey(), null)
  await catalog.refresh()
  assert.equal(list()[0].revision, revision)
  const fresh = list()[0]

  unlinkSync(file)
  assert.deepEqual(list(), [])
  assert.equal(await fresh.readKey(), null)
  assert.ok(changed.mock.callCount() >= 3)
})

test('replacing or removing a direct card invalidates an earlier image selection', async (t) => {
  const { catalog, list, changed } = fixture(t)
  const row = await catalog.connect(card, config.model)
  const [first] = list()
  const second = {
    ...card,
    instanceId: row.instanceId,
    value: { ...card.value, apiKey: 'fixture-replaced' },
  }

  await catalog.connect(second, config.model)
  const [current] = list()

  assert.notEqual(current.revision, first.revision)
  assert.equal(await first.readKey(), null)
  assert.equal(await current.readKey(), second.value.apiKey)
  await catalog.remove(row.instanceId)
  assert.deepEqual(list(), [])
  assert.equal(await current.readKey(), null)
  assert.equal(changed.mock.callCount(), 3)
})

test('a borrowed connection stays in the external list only', async (t) => {
  const { catalog, list } = fixture(t)

  await catalog.connect({ card: 'other', label: 'External' }, config.model, randomUUID())
  assert.deepEqual(list(), [])
})
