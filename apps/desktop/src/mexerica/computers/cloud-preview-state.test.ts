import assert from 'node:assert/strict'
import { test } from 'node:test'

import { eligibleCloudRead, sameCloudOffer, validCloudOffer } from './cloud-preview-state.ts'

import type { CloudOffer } from './cloud-preview-state'

const offer: CloudOffer = {
  revision: 'test',
  currency: 'BRL',
  region: 'BR',
  amountMinor: 123,
  vcpus: 2,
  memoryGiB: 4,
}
const eligible = {
  enabled: true,
  authorized: true,
  compatibleAI: true,
  enabledRegion: true,
  hasStock: true,
  verifiedOffer: offer,
}

test('offers only when every gate is true', () => {
  assert.deepEqual(eligibleCloudRead(eligible), { kind: 'offer', offer })
  assert.deepEqual(eligibleCloudRead({ ...eligible, enabled: false }), { kind: 'hidden' })
  for (const [gate, reason] of [
    ['authorized', 'permission'],
    ['compatibleAI', 'ai'],
    ['enabledRegion', 'region'],
    ['hasStock', 'stock'],
  ]) {
    assert.deepEqual(eligibleCloudRead({ ...eligible, [gate]: false }), {
      kind: 'unavailable',
      reason,
    })
  }
  assert.deepEqual(eligibleCloudRead({ ...eligible, verifiedOffer: null }), {
    kind: 'unavailable',
    reason: 'offer',
  })
})

test('never formats an invalid or unsupported quote, nor treats a changed one as accepted', () => {
  assert.equal(validCloudOffer({ ...offer, amountMinor: -1 }), false)
  assert.equal(validCloudOffer({ ...offer, amountMinor: 1.5 }), false)
  assert.equal(validCloudOffer({ ...offer, revision: ' ' }), false)
  assert.equal(validCloudOffer({ ...offer, region: '' }), false)
  assert.equal(validCloudOffer({ ...offer, currency: 'EUR' as 'USD' }), false)
  assert.equal(sameCloudOffer(offer, { ...offer }), true)
  for (const change of [
    { revision: 'another' },
    { amountMinor: 1234 },
    { currency: 'USD' },
    { region: 'US' },
    { vcpus: 1 },
    { memoryGiB: 8 },
  ] as const) {
    assert.equal(sameCloudOffer(offer, { ...offer, ...change }), false)
  }
})
