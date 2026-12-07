import assert from 'node:assert/strict'
import { test } from 'node:test'

import { catalogCardState } from './catalog-card.ts'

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
