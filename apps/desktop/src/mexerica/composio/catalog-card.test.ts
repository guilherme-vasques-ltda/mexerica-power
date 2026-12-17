import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accountsLines, catalogCardState } from './catalog-card.ts'

test('a service with no account offers Connect', () => {
  assert.deepEqual(catalogCardState([]), { summary: null, action: 'Connect' })
})

test('one account is named, several are counted, and both open Manage', () => {
  assert.deepEqual(catalogCardState([{ label: 'Work', attention: false }]), {
    summary: { text: 'Only me · Work', attention: false },
    action: 'Manage',
  })
  assert.deepEqual(
    catalogCardState([
      { label: 'Work', attention: false },
      { label: 'Home', attention: false },
    ]),
    { summary: { text: '2 connections', attention: false }, action: 'Manage' },
  )
})

test('an account that stopped asks to reconnect', () => {
  assert.deepEqual(catalogCardState([{ label: 'Work', attention: true }]), {
    summary: { text: 'Reconnect required · Work', attention: true },
    action: 'Reconnect',
  })
  assert.deepEqual(
    catalogCardState([
      { label: 'Work', attention: true },
      { label: 'Home', attention: false },
    ]),
    {
      summary: { text: '1 of 2 connections need attention', attention: true },
      action: 'Reconnect',
    },
  )
})

test("one account shared with the team says so instead of being the member's own", () => {
  assert.deepEqual(
    catalogCardState(accountsLines([{ displayName: 'Sales', status: 'active' }], true)),
    {
      summary: { text: 'Shared with the team · Sales', attention: false },
      action: 'Connect',
    },
    'the member can still connect an account of their own',
  )
  assert.deepEqual(catalogCardState(accountsLines([{ displayName: 'Mine', status: 'active' }])), {
    summary: { text: 'Only me · Mine', attention: false },
    action: 'Manage',
  })
})
