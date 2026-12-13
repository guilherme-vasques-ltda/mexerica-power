import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { unlinkSync } from 'node:fs'
import { test } from 'node:test'

import { otherEngine } from '../../../../src/mexerica/engine/choice.ts'

import { config, setup } from './test-host.ts'

import type { LocalEngine } from '../../../../src/mexerica/engine/contract.ts'
import type { RuntimeInstance } from '../../../../src/types/runtime.ts'

const { selectionCatalog } = await import('./catalog.ts')
const value = {
  baseUrl: config.baseUrl,
  models: [config.model],
  type: config.protocol,
  apiKey: 'fictional',
}

test('only the verified build and current account can advertise an embedded profile', async (t) => {
  const fixtures = setup(t)
  const { identity, file } = fixtures
  let updates = 0
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => identity,
    notify: () => {
      updates++
    },
  })

  assert.deepEqual(catalog.status(), {})
  assert.equal((await catalog.refresh()).profiles.length, 0)
  const row = await catalog.connect({ label: 'My connection', card: 'other', value }, config.model)

  assert.equal(row.ready, true)
  assert.equal(row.runtimeId, `local_owner_device_mexerica-engine_${row.instanceId}`)
  assert.ok(!JSON.stringify(catalog.status()).includes(value.apiKey))
  assert.equal(updates, 2)
  catalog.reset()
  assert.equal(catalog.current(), undefined)
  assert.deepEqual((await catalog.refresh()).profiles, [row])
  identity.owner = 'next'
  assert.deepEqual(catalog.status(), {})
  assert.equal((await catalog.refresh()).profiles.length, 0)
  await assert.rejects(catalog.remove(row.instanceId))
  identity.owner = 'owner'
  await catalog.refresh()
  unlinkSync(file)
  assert.deepEqual(catalog.status(), {})
  await assert.rejects(catalog.refresh())
  await catalog.remove(row.instanceId)
  assert.equal(
    [...fixtures.store.values()].some((s) => s.includes(value.apiKey)),
    false,
  )
})

test('direct card exposes only its protocol to the local picker, not the runtime announcement', async (t) => {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: t.mock.fn(),
  })
  const baseUrl = 'https://provider.invalid/private-route'
  const apiKey = 'fixture-private-direct-card'
  const profile = await catalog.connect(
    {
      card: 'other',
      label: 'Direct card',
      value: { type: 'anthropic-messages', baseUrl, models: [config.model], apiKey },
    },
    config.model,
  )
  const local = await catalog.refresh()

  assert.equal(profile.protocol, 'anthropic-messages')
  assert.equal(local.profiles[0].protocol, 'anthropic-messages')
  const status = catalog.status()

  assert.deepEqual(status.mexericaEngine?.profiles[0], {
    instanceId: profile.instanceId,
    label: 'Direct card',
    model: config.model,
    kind: 'card',
    sourceInstanceId: undefined,
    ready: true,
  })
  t.mock.method(fixtures.host, 'probe', () => Promise.reject(new Error('Fixture unavailable')))
  const offline = await catalog.refresh()

  assert.equal(offline.profiles[0].ready, false)
  assert.equal(offline.profiles[0].protocol, 'anthropic-messages')
  const exposed = JSON.stringify([local, profile, status, offline])

  assert.doesNotMatch(exposed, /provider\.invalid|private-route/u)
  assert.ok(!exposed.includes(apiKey))
})

const external: RuntimeInstance = {
  id: 'external-one',
  label: 'My name',
  provider: 'opencode',
  kind: 'local',
  status: 'active',
  createdAt: '',
  local: {
    ownerUserId: 'owner',
    deviceId: 'here',
    signedIn: true,
    online: true,
    deviceLabel: 'Computer',
    instanceId: randomUUID(),
    engine: { origin: 'external', version: '2.0.0' },
  },
}

test('invite only a linked card or managed model, and return to exactly its external profile', () => {
  const sourceInstanceId = external.local?.instanceId
  const offer: LocalEngine = {
    build: '1.8.0',
    profiles: [
      {
        runtimeId: 'embedded-one',
        instanceId: `engine-${randomUUID()}`,
        card: 'other',
        model: 'demo',
        label: 'Mine',
        ready: true,
        kind: 'card',
        sourceInstanceId,
      },
    ],
  }

  assert.equal(otherEngine(external, [], offer, false, 'free'), undefined)
  assert.equal(
    otherEngine({ ...external, local: { ...external.local!, engine: undefined } }, [], offer, true),
    undefined,
  )
  assert.equal(
    otherEngine({ ...external, local: { ...external.local!, online: false } }, [], offer, true),
    undefined,
  )
  assert.equal(otherEngine(external, [], offer, true)?.id, 'embedded')
  assert.equal(otherEngine(external, [], offer, false, 'mexerica-ai/demo')?.id, 'embedded')
  const embedded: RuntimeInstance = {
    ...external,
    id: 'embedded-one',
    provider: 'mexerica-engine',
    local: {
      ...external.local!,
      engine: { origin: 'embedded', version: offer.build, sourceInstanceId },
    },
  }
  const different = { ...external, id: 'another', local: { ...external.local!, deviceId: 'there' } }

  assert.equal(otherEngine(embedded, [different], offer, false)?.available, false)
  assert.equal(otherEngine(embedded, [different, external], offer, false)?.id, external.id)
})

test('setting up OpenCode keeps a primary connection visible for rotation and removal', async (t) => {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: () => {},
  })
  const setupCard = { label: 'Original', card: 'other' as const, value }
  const row = await catalog.connect(setupCard, config.model)
  const externalId = randomUUID()

  await catalog.share(
    row.instanceId,
    async (profile, settings) => {
      assert.equal(profile.instanceId, row.instanceId)
      assert.equal(settings?.type, value.type)

      return externalId
    },
    async (id) => {
      assert.equal(id, externalId)
    },
  )
  const paired = catalog.current()?.profiles[0]

  assert.equal(paired?.primary, true)
  assert.equal(paired?.sourceInstanceId, externalId)
  const updated = await catalog.connect(setupCard, config.model)

  assert.equal(updated.instanceId, row.instanceId)
  assert.equal(updated.sourceInstanceId, externalId)
  assert.equal(catalog.current()?.profiles.length, 1)
  await catalog.remove(updated.instanceId)
  assert.deepEqual(catalog.current()?.profiles, [])
})

test('editing or unlinking a borrowed connection republishes its readiness', async (t) => {
  const source = randomUUID()
  let linked = true
  const fixtures = setup(t, {
    cards: {
      bind: () => ({ kind: 'card', ref: 'ref', sourceInstanceId: source, model: config.model }),
      resolve: () => ({ ...config, key: async () => (linked ? 'fictional' : null) }),
    },
  })
  let updates = 0
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: () => {
      updates++
    },
  })
  const { refreshBorrowed } = await import('./announcement.ts')

  await catalog.connect({ card: 'other', label: 'Card' }, config.model, source)
  await refreshBorrowed(catalog, randomUUID())
  assert.equal(updates, 1)
  for (const ready of [false, true]) {
    linked = ready
    await refreshBorrowed(catalog, source)
    assert.equal(catalog.current()?.profiles[0].ready, ready)
  }
  assert.equal(updates, 3)
})

test('removing an added OpenCode instance refreshes the borrowed profile from the persisted inventory', async (t) => {
  const { InstanceControllers } = await import('../../local-runtime/instance-controllers.ts')
  const { userDir } = await import('../../local-runtime/controller-types.ts')
  const { readInstances } = await import('../../local-runtime/agent-instances.ts')
  const { refreshBorrowed } = await import('./announcement.ts')
  const source = randomUUID()
  const fixtures = setup(t, {
    cards: {
      bind: () => ({ kind: 'card', ref: 'ref', sourceInstanceId: source, model: config.model }),
      resolve: (owner) => ({
        ...config,
        key: async () =>
          readInstances(userDir(fixtures.root, owner)).some((row) => row.instanceId === source)
            ? 'fictional'
            : null,
      }),
    },
  })
  const { owner } = fixtures.identity
  const announced: boolean[] = []
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: () => announced.push(Boolean(catalog.status().mexericaEngine?.profiles[0].ready)),
  })
  const instances = new InstanceControllers(
    {
      dataDir: () => fixtures.root,
      onInstanceRemoved: (user: string, id: string) => {
        assert.equal(user, owner)

        return refreshBorrowed(catalog, id)
      },
    } as ConstructorParameters<typeof InstanceControllers>[0],
    () =>
      ({ shutdown: async () => {} }) as ReturnType<
        ConstructorParameters<typeof InstanceControllers>[1]
      >,
    () => {},
  )

  await instances.load(owner)
  instances.add({ provider: 'opencode', instanceId: source, state: 'ready', label: 'Card' }, owner)
  instances.persist(owner)
  await catalog.connect({ card: 'other', label: 'Card' }, config.model, source)
  await instances.request({ method: 'remove', instanceId: source }, owner)
  assert.deepEqual(announced, [true, false])
})
