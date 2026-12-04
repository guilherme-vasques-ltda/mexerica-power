import assert from 'node:assert/strict'
import test from 'node:test'

import { AVAILABLE_CATALOG } from '../views/addIntegrationCatalog.ts'

import { isMexericaConnectorAvailable, mexericaCloudFederation } from './connector-availability.ts'

test('AWS by OIDC role is not offered while federation is off; Tailscale still is', () => {
  const keys = AVAILABLE_CATALOG.flatMap((category) => category.items.map((item) => item.key))

  assert.equal(mexericaCloudFederation.enabled, false)
  assert.equal(isMexericaConnectorAvailable('aws'), false)
  assert.ok(!keys.includes('aws'))
  assert.ok(keys.includes('tailscale'))
  assert.ok(keys.includes('gcp'))
})

test('the paused connectors stay paused alongside it', () => {
  assert.equal(isMexericaConnectorAvailable('supabase'), false)
  assert.equal(isMexericaConnectorAvailable('vercel'), false)
  assert.equal(isMexericaConnectorAvailable('tailscale'), true)
})
