import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { RuntimeInstance } from '../../types/runtime.ts'

mock.module('../availability.ts', { namedExports: { MEXERICA_ENGINE_ENABLED: true } })
const { engineDetails } = await import('./settings.ts')

const local = { deviceId: 'mac', deviceLabel: 'Mac', ownerUserId: 'owner', signedIn: false }

test('a bundled engine remains read-only even when its installation report is incomplete', () => {
  const instance = { provider: 'mexerica-engine' as const, local }

  assert.deepEqual(engineDetails(instance), {
    embedded: true,
    description: 'Built-in engine — included and tested',
  })
})

test('prior OpenCode settings remain distinct from a reported external installation', () => {
  const instance = { provider: 'opencode' as const, local }
  const engine = { origin: 'external' as const, version: 'v2.0.0' }

  assert.deepEqual(engineDetails(instance), {
    embedded: false,
    description: 'OpenCode — previous configuration',
  })
  assert.deepEqual(engineDetails({ ...instance, local: { ...local, engine } }), {
    embedded: false,
    description: 'OpenCode — installed on this computer · Version v2.0.0',
  })
})

test('other providers and hosted agents keep the standard runtime description', () => {
  const hosted: Pick<RuntimeInstance, 'provider' | 'local'> = { provider: 'opencode' }

  assert.equal(engineDetails(hosted), undefined)
  assert.equal(engineDetails({ provider: 'codex', local }), undefined)
})
