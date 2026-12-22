import assert from 'node:assert/strict'
import { test } from 'node:test'

import { noteTurnEnd, takeQuietEnd } from './quietEnd.ts'

const tab = (error: string | null = null) => [{ streamId: 'stream', error }]

test('only an end the server calls quiet shows no notice, once', () => {
  noteTurnEnd('stream', { quiet: true })
  assert.equal(takeQuietEnd('stream', tab()), true)
  assert.equal(takeQuietEnd('stream', tab()), false)

  noteTurnEnd('stream', {})
  assert.equal(takeQuietEnd('stream', tab()), false)
})

test('an error on this computer is never silenced', () => {
  noteTurnEnd('stream', { quiet: true })
  assert.equal(takeQuietEnd('stream', tab('Lost connection')), false)
})

test('a later turn on the same stream takes the quiet back', () => {
  noteTurnEnd('stream', { quiet: true })
  noteTurnEnd('stream', {})
  assert.equal(takeQuietEnd('stream', tab()), false)
})
