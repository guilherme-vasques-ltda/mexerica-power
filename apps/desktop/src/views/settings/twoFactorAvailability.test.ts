import assert from 'node:assert/strict'
import { test } from 'node:test'

import { canTurnOnTwoFactor } from './twoFactorAvailability.ts'

test('a server that announces no storage turns the button off', () => {
  assert.equal(canTurnOnTwoFactor({ available: false }, false), false)
})

test('a server that announces storage, or an older one that says nothing, leaves it on', () => {
  assert.equal(canTurnOnTwoFactor({ available: true }, false), true)
  assert.equal(canTurnOnTwoFactor({}, false), true)
})

test('an older server that refuses setup turns it off for this visit', () => {
  assert.equal(canTurnOnTwoFactor({}, true), false)
})
