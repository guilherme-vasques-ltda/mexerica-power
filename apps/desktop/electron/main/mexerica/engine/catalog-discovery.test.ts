import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mock, test } from 'node:test'

import { config, setup } from './test-host.ts'

import type { ModelDiscovery } from './provider-checks.ts'

const result = mock.fn<() => Promise<ModelDiscovery>>(async () => assert.fail('unexpected refresh'))

mock.module('./provider-checks.ts', {
  namedExports: {
    providerChecks: async (action: string) => {
      assert.equal(action, 'discover')

      return result()
    },
  },
})

const { connectionModels } = await import('./catalog-models.ts')
const { chooseVisibility, readModelVisibility, writeModelVisibility } =
  await import('./model-visibility.ts')
const { scopeOf } = await import('./profile.ts')

test('partial discovery only adds; restricted and unknown results leave old preferences untouched', async (t) => {
  const { host, id, profile, root, identity, keys } = setup(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected request'))
  const models = [config.model, 'old-model']

  await host.connect(id, { ...config, models }, 'fixture')
  const initial = chooseVisibility(readModelVisibility(profile.folder, models), {
    showNew: false,
    visible: ['old-model'],
  })

  writeModelVisibility(profile.folder, initial)
  const file = join(profile.folder, 'model-visibility.json')
  const refresh = (resolution: ModelDiscovery) => {
    result.mock.mockImplementationOnce(async () => resolution)

    return connectionModels({
      action: 'refresh',
      check: () => {},
      id,
      identity,
      keys,
      managedModels: async () => assert.fail('unexpected managed discovery'),
      root,
      scope: scopeOf(identity),
      signal: new AbortController().signal,
    })
  }

  await refresh({
    status: 'ok',
    completeness: 'partial',
    models: ['new-model', 'vector'],
    details: { vector: { operations: ['embed'], supportsGenerateContent: false } },
  })
  const partial = readModelVisibility(profile.folder, [])

  assert.deepEqual(partial.available, [...models, 'new-model'])
  assert.deepEqual(partial.seen, [...initial.seen, { id: 'new-model', visible: false }])
  const before = readFileSync(file)

  await assert.rejects(refresh({ status: 'restricted', completeness: 'denied' }))
  await assert.rejects(refresh({ status: 'unreached', completeness: 'unknown' }))
  await refresh({ status: 'ok', completeness: 'partial', models: [] })
  assert.deepEqual(readFileSync(file), before)

  await refresh({ status: 'ok', completeness: 'complete', models: [] })
  const cleared = readModelVisibility(profile.folder, [])

  assert.deepEqual(cleared.available, [])
  assert.deepEqual(cleared.seen, partial.seen)

  await refresh({ status: 'ok', completeness: 'complete', models: ['old-model'] })
  assert.deepEqual(readModelVisibility(profile.folder, []).seen, [
    { id: 'old-model', visible: true },
    { id: config.model, visible: false },
    { id: 'new-model', visible: false },
  ])
  assert.equal(fetch.mock.callCount(), 0)
})
