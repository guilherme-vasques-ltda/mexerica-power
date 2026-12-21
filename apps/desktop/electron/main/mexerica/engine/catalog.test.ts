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

test('model visibility stays in the profile file and advertises only the selected models', async (t) => {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    modelList: () => true,
    notify: t.mock.fn(),
  })
  const card = await catalog.connect(
    { card: 'other', label: 'Fixture', value: { ...value, models: ['demo', 'other'] } },
    config.model,
  )
  const before = [...fixtures.store.entries()]
  const signal = new AbortController().signal
  const unused = async () => assert.fail('Unexpected managed gateway call')

  assert.deepEqual(catalog.status().mexericaEngine?.profiles[0].models, ['demo', 'other'])
  const args = { id: card.instanceId, signal, managedModels: unused }

  await catalog.models({ ...args, action: { showNew: false, visible: ['other'] } })
  assert.deepEqual(catalog.status().mexericaEngine?.profiles[0].models, ['other'])
  assert.deepEqual([...fixtures.store.entries()], before)
  catalog.reset()
  await catalog.refresh()
  assert.deepEqual(await catalog.models({ ...args, action: 'read' }), {
    showNew: false,
    models: [
      { id: 'demo', visible: false },
      { id: 'other', visible: true },
    ],
  })
  fixtures.identity.owner = 'other'
  await assert.rejects(catalog.models({ ...args, action: 'read' }))
})

test('a card the server took out keeps its saved profile but is no longer ready', async (t) => {
  const fixtures = setup(t)
  let off = false
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    cardOff: (card) => off && card === 'other',
    notify: t.mock.fn(),
  })
  const card = await catalog.connect({ card: 'other', label: 'Fixture', value }, config.model)

  assert.equal(card.ready, true)
  off = true
  catalog.reset()
  const state = await catalog.refresh()

  assert.deepEqual(
    state.profiles.map(({ instanceId, ready }) => ({ instanceId, ready })),
    [{ instanceId: card.instanceId, ready: false }],
  )
  off = false
  catalog.reset()
  assert.equal((await catalog.refresh()).profiles[0].ready, true)
})

test('a legacy connection keeps its ID and key while sibling connections are added and edited', async (t) => {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: t.mock.fn(),
  })
  const firstSetup = { label: 'Maritaca AI', card: 'maritaca' as const, value }
  const first = await catalog.connect(firstSetup, config.model)
  const metadata = [...fixtures.store.keys()].find((key) =>
    key.startsWith('mexerica-engine.catalog.'),
  )

  assert.ok(metadata)
  const raw = fixtures.store.get(metadata) ?? ''
  const [{ number: _number, ...legacy }] = JSON.parse(raw)

  fixtures.store.set(metadata, JSON.stringify([legacy]))
  catalog.reset()
  const migrated = (await catalog.refresh()).profiles[0]

  assert.equal(migrated.runtimeId, first.runtimeId)
  assert.equal(migrated.label, 'Maritaca AI - Connection 1')
  assert.equal(fixtures.store.get(metadata), JSON.stringify([legacy]))
  const settings = (apiKey: string) => ({ ...firstSetup, value: { ...value, apiKey } })
  const [second, third] = await Promise.all([
    catalog.connect(settings('fixture-two'), config.model),
    catalog.connect(settings('fixture-three'), config.model),
  ])

  assert.equal(new Set([first.instanceId, second.instanceId, third.instanceId]).size, 3)
  assert.deepEqual([second.number, third.number], [2, 3])
  const keyEntries = () => [...fixtures.store.entries()].filter(([key]) => key !== metadata)
  const beforeRename = keyEntries()

  await catalog.rename(second.instanceId, '  Studio  ')
  assert.equal(
    catalog.current()?.profiles.find((row) => row.instanceId === second.instanceId)?.label,
    'Studio',
  )
  assert.deepEqual(keyEntries(), beforeRename)
  await assert.rejects(catalog.rename(second.instanceId, 'fixture-two'))
  await assert.rejects(
    catalog.connect(
      { ...settings('fixture-new'), instanceId: second.instanceId, card: 'glm' },
      config.model,
    ),
  )
  await assert.rejects(
    catalog.connect({ ...settings('fixture-new'), instanceId: second.instanceId }, 'wrong-model'),
  )
  const updated = await catalog.connect(
    { ...settings('fixture-new'), instanceId: second.instanceId },
    config.model,
  )

  assert.equal(updated.runtimeId, second.runtimeId)
  assert.equal(updated.label, 'Studio')
  assert.equal(keyEntries().length, 3)
  assert.ok(keyEntries().some(([, saved]) => saved.includes('fixture-new')))
  assert.ok(keyEntries().every(([, saved]) => !saved.includes('fixture-two')))
  assert.ok(keyEntries().some(([, saved]) => saved.includes(value.apiKey)))
  assert.ok(!JSON.stringify(catalog.status()).includes('fixture-new'))
  fixtures.identity.owner = 'other'
  await assert.rejects(catalog.rename(second.instanceId, 'Another'))
  await assert.rejects(catalog.remove(second.instanceId))
  fixtures.identity.owner = 'owner'
  await catalog.remove(second.instanceId)
  assert.deepEqual(
    catalog.current()?.profiles.map((row) => row.runtimeId),
    [first.runtimeId, third.runtimeId],
  )
  assert.equal(catalog.current()?.profiles.at(-1)?.label, 'Maritaca AI - Connection 3')
})

test('adoption is explicit, checks the approved revision and only stores a reference', async (t) => {
  const instanceId = randomUUID()
  const secret = 'legacy-fixture-secret'
  let ref = 'approved'
  const legacy = {
    available: (owner: string, device: string) =>
      owner === 'owner' && device === 'device'
        ? [{ instanceId, card: 'maritaca' as const, model: config.model, ref }]
        : [],
    bind: () => ({ kind: 'card' as const, sourceInstanceId: instanceId, model: config.model, ref }),
    resolve: () => ({ ...config, key: async () => secret }),
  }
  const fixtures = setup(t, { cards: legacy })
  const catalog = selectionCatalog({
    ...fixtures,
    legacy,
    identity: () => fixtures.identity,
    notify: t.mock.fn(),
  })

  assert.deepEqual((await catalog.refresh()).legacy, [{ card: 'maritaca', instanceId }])
  assert.deepEqual(catalog.current()?.profiles, [])
  assert.equal(fixtures.store.size, 0)
  const offered = await catalog.legacyForApproval(instanceId)

  assert.equal(offered?.ref, 'approved')
  ref = 'rotated'
  await assert.rejects(catalog.adoptLegacy(instanceId, 'approved'))
  fixtures.identity.owner = 'other'
  await assert.rejects(catalog.adoptLegacy(instanceId, ref))
  fixtures.identity.owner = 'owner'
  const profile = await catalog.adoptLegacy(instanceId, ref)

  assert.equal(profile.ready, true)
  assert.equal(profile.label, 'Maritaca AI - Connection 1')
  assert.equal(profile.sourceInstanceId, instanceId)
  assert.deepEqual(catalog.current()?.legacy, [])
  assert.ok(!JSON.stringify([...fixtures.store.values()]).includes(secret))
  assert.ok(!JSON.stringify([profile, catalog.status()]).includes(ref))
  await assert.rejects(catalog.rename(profile.instanceId, secret))
  await catalog.rename(profile.instanceId, 'Fresh')
  assert.equal(catalog.current()?.profiles[0].label, 'Fresh')
  await catalog.remove(profile.instanceId)
  assert.deepEqual(catalog.current()?.profiles, [])
  assert.deepEqual(catalog.current()?.legacy, [{ card: 'maritaca', instanceId }])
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
    botTopicRelay: 1,
    label: 'Other compatible AI - Connection 1',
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

test('legacy linked profiles can opt in, but Pi connections never offer a switch to OpenCode', () => {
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

  assert.equal(otherEngine(embedded, [different], offer, false), undefined)
  assert.equal(otherEngine(embedded, [different, external], offer, false), undefined)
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
  const updated = await catalog.connect({ ...setupCard, instanceId: row.instanceId }, config.model)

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
