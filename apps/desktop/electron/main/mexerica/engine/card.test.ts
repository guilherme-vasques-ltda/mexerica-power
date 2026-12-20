import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { writeInstances } from '../../local-runtime/agent-instances.ts'
import { userDir } from '../../local-runtime/controller-types.ts'
import { saveCustomProvider } from '../../local-runtime/custom-provider.ts'

import { engineCards, readEngineCardLinks } from './card.ts'

import type { KeyStore } from '../compatible-connection.ts'
import type { TestContext } from 'node:test'

const owner = 'owner'
const model = 'local-demo'
const entry = {
  type: 'openai-chat',
  name: 'Local',
  models: [model, 'alternative'],
  baseUrl: 'https://example.invalid/v1',
}

async function setup(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-card-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const instanceId = randomUUID()
  const connection = { instanceId, runtimeId: 'external', card: 'other' }
  const instance = { instanceId, provider: 'opencode', label: 'Existing', state: 'ready' } as const
  const account = userDir(root, owner)
  const dir = userDir(path.join(root, 'instances', instanceId), owner)
  const file = path.join(account, 'mexerica-connect-ai.json')
  const store = new Map<string, string>()
  const keys: KeyStore = {
    get: (name) => Promise.resolve(store.get(name) ?? null),
    set: (name, value) => {
      store.set(name, value)

      return Promise.resolve()
    },
    delete: (name) => Promise.resolve(store.delete(name)),
  }
  const secret = randomBytes(32).toString('hex')
  const makeCards = () => engineCards(root, keys, (id) => readEngineCardLinks(root, id))

  writeInstances(account, [instance])
  writeFileSync(file, JSON.stringify([connection]))
  await saveCustomProvider(keys, dir, 'opencode', { ...entry, apiKey: secret })

  return { root, instance, connection, account, dir, file, store, keys, secret, makeCards }
}

test('the card resolves lazily without copying the credential or writing to the source', async (t) => {
  const { instance, file, dir, makeCards, secret, keys, store } = await setup(t)
  const metadata = path.join(dir, 'custom-providers.json')
  const initial = [readFileSync(file), readFileSync(metadata)]
  const get = t.mock.method(keys, 'get')
  const set = t.mock.method(keys, 'set')
  const remove = t.mock.method(keys, 'delete')
  const binding = makeCards().bind(owner, instance.instanceId, model)

  assert.deepEqual(Object.keys(binding).sort(), ['kind', 'model', 'ref', 'sourceInstanceId'])
  assert.ok(!JSON.stringify(binding).includes(secret))
  const card = makeCards().resolve(owner, binding)

  assert.equal(card.baseUrl, entry.baseUrl)
  assert.equal(card.protocol, entry.type)
  assert.equal(card.model, model)
  assert.equal(get.mock.callCount(), 0)
  assert.ok((await card.key()) === secret)
  assert.equal(get.mock.callCount(), 1)
  assert.equal(set.mock.callCount(), 0)
  assert.equal(remove.mock.callCount(), 0)
  assert.equal(store.size, 1)
  assert.deepEqual([readFileSync(file), readFileSync(metadata)], initial)
})

test('the binding belongs to one owner, card, runtime and model', async (t) => {
  const { instance, makeCards, connection, file, account, keys } = await setup(t)
  const cards = makeCards()
  const binding = cards.bind(owner, instance.instanceId, model)
  const card = cards.resolve(owner, binding)
  const get = t.mock.method(keys, 'get')

  assert.throws(() => cards.bind(owner, instance.instanceId, 'absent'), /unavailable/)
  assert.throws(() => cards.resolve('other', binding), /unavailable/)
  assert.throws(() => cards.resolve('../owner', binding), /unavailable/)
  assert.throws(() => cards.resolve(owner, { ...binding, model: 'alternative' }), /unavailable/)
  assert.throws(() => cards.resolve(owner, { ...binding, ref: '' }), /unavailable/)
  writeFileSync(file, JSON.stringify([{ ...connection, runtimeId: 'replacement' }]))
  assert.equal(await card.key(), null)
  writeFileSync(file, JSON.stringify([connection]))
  writeInstances(account, [{ ...instance, state: 'pending' }])
  assert.equal(await card.key(), null)
  writeInstances(account, [{ ...instance, provider: 'pi' }])
  assert.equal(await card.key(), null)
  writeInstances(account, [])
  assert.equal(await card.key(), null)
  assert.equal(get.mock.callCount(), 0)
})

test('only the local legacy link is offered for approval and no key is read to display it', async (t) => {
  const { instance, connection, file, keys, secret, makeCards } = await setup(t)
  const cards = makeCards()
  const get = t.mock.method(keys, 'get')
  const local = {
    ...connection,
    runtimeId: `local_${owner}_device_opencode_${instance.instanceId}`,
  }

  assert.deepEqual(cards.available?.(owner, 'device'), [])
  writeFileSync(file, JSON.stringify([local]))
  const offered = cards.available?.(owner, 'device') ?? []

  assert.equal(offered.length, 1)
  assert.equal(offered[0]?.card, 'other')
  assert.equal(offered[0]?.model, model)
  assert.ok(!JSON.stringify(offered).includes(secret))
  assert.deepEqual(cards.available?.(owner, 'another'), [])
  assert.deepEqual(cards.available?.('another', 'device'), [])
  assert.equal(get.mock.callCount(), 0)
})

test('a provider edit or key rotation never repurposes a previously opened card', async (t) => {
  const { instance, makeCards, dir, keys } = await setup(t)
  const cards = makeCards()
  const binding = cards.bind(owner, instance.instanceId, model)
  const initial = cards.resolve(owner, binding)

  await saveCustomProvider(keys, dir, 'opencode', { ...entry, models: ['alternative'] })
  assert.equal(await initial.key(), null)
  const replacement = randomBytes(32).toString('hex')

  await saveCustomProvider(keys, dir, 'opencode', { ...entry, apiKey: replacement })
  assert.throws(() => cards.resolve(owner, binding), /unavailable/)
  assert.equal(await initial.key(), null)
  const next = cards.resolve(owner, cards.bind(owner, instance.instanceId, model))

  assert.ok((await next.key()) === replacement)
  await saveCustomProvider(keys, dir, 'opencode', null)
  assert.equal(await next.key(), null)
  assert.throws(() => cards.bind(owner, instance.instanceId, model), /unavailable/)
})

test('a locked store or an unlink while the store is reading refuses the request', async (t) => {
  const { instance, makeCards, keys, file } = await setup(t)
  const cards = makeCards()
  const card = cards.resolve(owner, cards.bind(owner, instance.instanceId, model))
  const read = keys.get

  keys.get = () => Promise.reject(new Error('locked'))
  assert.equal(await card.key(), null)
  keys.get = async (item) => {
    const value = await read(item)

    rmSync(file)

    return value
  }
  assert.equal(await card.key(), null)
})

test('a linked settings file cannot become an engine connection', async (t) => {
  const { instance, makeCards, dir } = await setup(t)

  linkSync(path.join(dir, 'custom-providers.json'), path.join(dir, 'alias'))
  assert.throws(() => makeCards().bind(owner, instance.instanceId, model), /unavailable/)
})

test('two cards using the same model cannot exchange credentials', async (t) => {
  const { root, instance, connection, account, dir, file, keys, secret, makeCards } = await setup(t)
  const other = { ...instance, instanceId: randomUUID() }
  const otherDir = userDir(path.join(root, 'instances', other.instanceId), owner)
  const otherSecret = randomBytes(32).toString('hex')

  writeInstances(account, [instance, other])
  writeFileSync(
    file,
    JSON.stringify([
      connection,
      { ...connection, instanceId: other.instanceId, runtimeId: 'other' },
    ]),
  )
  await saveCustomProvider(keys, otherDir, 'opencode', {
    ...entry,
    type: 'anthropic-messages',
    apiKey: otherSecret,
  })
  const cards = makeCards()
  const binding = cards.bind(owner, instance.instanceId, model)
  const first = cards.resolve(owner, binding)
  const second = cards.resolve(owner, cards.bind(owner, other.instanceId, model))

  assert.throws(
    () => cards.resolve(owner, { ...binding, sourceInstanceId: other.instanceId }),
    /unavailable/,
  )
  assert.equal(second.protocol, 'anthropic-messages')
  assert.ok((await first.key()) === secret)
  assert.ok((await second.key()) === otherSecret)
  await saveCustomProvider(keys, dir, 'opencode', null)
  assert.equal(await first.key(), null)
  assert.ok((await second.key()) === otherSecret)
})
