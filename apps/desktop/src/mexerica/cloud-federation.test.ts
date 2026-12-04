import assert from 'node:assert/strict'
import test from 'node:test'

import { AVAILABLE_CATALOG } from '../views/addIntegrationCatalog.ts'

import { readFileSync } from 'node:fs'

import {
  isBindAnotherOffered,
  isMexericaConnectorAvailable,
  mexericaCloudFederation,
  tailscaleFederatedDefault,
} from './connector-availability.ts'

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

test('an existing AWS account offers no way to bind another role while federation is off', () => {
  assert.equal(isBindAnotherOffered('aws'), false)
  assert.equal(isBindAnotherOffered('gcp'), true)
  assert.equal(isBindAnotherOffered('azure'), true)
})

test('Tailscale opens on the client secret, and again after the dialog closes and reopens', () => {
  const state = readFileSync(
    new URL('../views/bind-account/use-token-state.ts', import.meta.url),
    'utf8',
  )

  assert.equal(tailscaleFederatedDefault(), false)
  assert.ok(state.includes('useState(tailscaleFederatedDefault)'))
  assert.ok(state.includes('setTailscaleFederated(tailscaleFederatedDefault())'))
  assert.ok(!state.includes('setTailscaleFederated(true)'))
})
