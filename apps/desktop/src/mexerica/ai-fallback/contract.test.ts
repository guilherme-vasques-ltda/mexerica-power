import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  equivalentModelsPath,
  fetchEquivalentModels,
  parseEquivalentModels,
} from '../../../shared/mexerica/equivalent-models.ts'

test('new Desktop asks for settings only on a server announcing version one', async () => {
  for (const response of [
    null,
    {},
    { equivalentFallbackModels: true },
    { equivalentFallbackModels: 2 },
  ]) {
    const calls: string[] = []
    const result = await fetchEquivalentModels('team', async (path) => {
      calls.push(path)

      return response
    })

    assert.equal(result, null)
    assert.deepEqual(calls, ['/agent/bots/capabilities'])
  }

  const teamPath = '/teams/team%2Fone/equivalent-models'
  const settings = { enabled: false, models: [{ runtimeId: 'aa', model: 'example' }] }
  const calls: string[] = []

  assert.equal(equivalentModelsPath('team/one'), teamPath)
  assert.deepEqual(
    await fetchEquivalentModels('team/one', async (path) => {
      calls.push(path)

      return path === teamPath ? settings : { equivalentFallbackModels: 1 }
    }),
    settings,
  )
  assert.deepEqual(calls, ['/agent/bots/capabilities', teamPath])
})

test('unrecognized settings are not mistaken for the default-on setting', () => {
  assert.equal(parseEquivalentModels({ fallbacks: {} }), null)
  assert.equal(parseEquivalentModels({ enabled: true, models: [{ model: 'example' }] }), null)
  assert.deepEqual(parseEquivalentModels({ enabled: true, models: [] }), {
    enabled: true,
    models: [],
  })
})
