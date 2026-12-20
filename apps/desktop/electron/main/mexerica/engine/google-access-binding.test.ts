import assert from 'node:assert/strict'
import { test } from 'node:test'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'
import { createGoogleAccess } from '../google-access.ts'

import { config, setup } from './test-host.ts'

const { selectionCatalog } = await import('./catalog.ts')
const { directGoogleAccess } = await import('./google-access-binding.ts')

test('only the current direct Google credential may carry a private declaration', async (t) => {
  const fixtures = setup(t)
  const { identity } = fixtures
  const catalog = selectionCatalog({ ...fixtures, identity: () => identity, notify: t.mock.fn() })
  const value = {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: [config.model],
    type: config.protocol,
    apiKey: 'fixture-first-key',
  }
  const exact = { label: 'Google', card: 'google', value } as const
  const profile = await catalog.connect(exact, config.model)
  const fake = await catalog.connect({ ...exact, label: 'Another', card: 'other' }, config.model)
  const access = createGoogleAccess({
    store: fixtures.keys,
    currentConnection: directGoogleAccess({
      ...fixtures,
      identity: () => identity,
      catalog: catalog.current,
    }),
  })
  const original = {
    owner: identity.owner,
    teamId: 'fixture',
    server: identity.server,
    guard: () => true,
  }
  const read = () => access.read(original, profile.instanceId)
  const before = await read()

  assert.equal((await access.read(original, fake.instanceId)).status, 'unavailable')
  assert.equal(before.status, 'missing')
  assert.ok(before.revision)
  const input = {
    revision: before.revision,
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    projectId: 'fixture-project',
    countryCode: 'BR',
    professional: true,
    adult: true,
    regionEligible: true,
    billingActive: true,
  }

  assert.equal((await access.declare(original, profile.instanceId, input)).privateAllowed, true)
  assert.equal(
    (await access.read({ ...original, teamId: 'different-team' }, profile.instanceId)).status,
    'missing',
  )
  await catalog.connect(
    {
      ...exact,
      instanceId: profile.instanceId,
      value: { ...value, apiKey: 'fixture-rotated-key' },
    },
    config.model,
  )
  const rotated = await read()

  assert.equal(rotated.status, 'outdated')
  assert.equal(await access.authority(original, profile.instanceId), null)
  assert.ok(rotated.revision)
  assert.notEqual(rotated.revision, before.revision)
  assert.equal(
    (await access.declare(original, profile.instanceId, { ...input, revision: rotated.revision }))
      .privateAllowed,
    true,
  )
  const confirmed = await read()

  assert.ok(confirmed.revision)
  await access.revoke(original, profile.instanceId, { revision: confirmed.revision })
  assert.equal(await access.authority(original, profile.instanceId), null)
  await catalog.remove(profile.instanceId)
  assert.equal((await read()).status, 'unavailable')
})
