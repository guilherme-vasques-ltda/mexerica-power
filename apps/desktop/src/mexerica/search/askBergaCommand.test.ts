import assert from 'node:assert/strict'
import { test } from 'node:test'

import { selectedRow } from './askBergaCommand.ts'

test('Enter keeps opening the first result while Berga is listed above it', () => {
  assert.equal(selectedRow(null, 4, true, false), 1)
  assert.equal(selectedRow(null, 4, false, false), 0)
})

test('Berga is chosen by itself only when the search ended with nothing else', () => {
  assert.equal(selectedRow(null, 1, true, true), -1)
  assert.equal(selectedRow(null, 1, true, false), 0)
})

test('what the person picked stays, within the list', () => {
  assert.equal(selectedRow(0, 4, true, false), 0)
  assert.equal(selectedRow(9, 4, true, false), 3)
})
