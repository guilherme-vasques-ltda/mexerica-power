import assert from 'node:assert/strict'
import { test } from 'node:test'

import { statusOffer } from './contract.ts'

test('only a recognized and complete server offer adds a duration choice', () => {
  const offer = {
    capability: 'plan-status-approval-v1',
    planRef: '00000001',
    botName: 'Bot Exemplo',
    waitUntil: Date.UTC(2026, 0, 1),
    sevenDaysUntil: Date.UTC(2026, 0, 8),
  }

  assert.deepEqual(statusOffer(offer), offer)
  assert.equal(statusOffer(undefined), undefined)
  assert.equal(statusOffer({ ...offer, capability: 'other' }), undefined)
  assert.equal(statusOffer({ ...offer, planRef: 'arbitrary title' }), undefined)
  assert.equal(statusOffer({ ...offer, waitUntil: Infinity }), undefined)
  assert.equal(statusOffer({ ...offer, sevenDaysUntil: offer.waitUntil }), undefined)
  assert.equal(statusOffer({ ...offer, botName: '<b>not a name</b>' })?.botName, undefined)
})
