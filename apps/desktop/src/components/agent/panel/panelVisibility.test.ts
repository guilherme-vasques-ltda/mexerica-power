import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeVisible, panelVisible } from './panelVisibility.ts'

test('a page is on screen unless its host covers it', () => {
  assert.equal(panelVisible(undefined), true)
  assert.equal(panelVisible(true), true)
  assert.equal(panelVisible(false), false)
})

test('the home counts as shown only on an on-screen panel without a conversation', () => {
  assert.equal(homeVisible(true, false), true)
  assert.equal(homeVisible(true, true), false)
  assert.equal(homeVisible(false, false), false)
})
