import assert from 'node:assert/strict'
import { test } from 'node:test'

import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'

import { asFailure, fail } from './private-room-failure.ts'

const codeOf = (error: unknown) => atlasErrorInfo(error).code

test('a masked server refusal does not claim the Bot computer is missing a Vault link', () => {
  const notFound = buildAtlasError('Room not found', 'not_found')

  assert.equal(codeOf(asFailure(notFound, 'private_bot_unavailable')), 'private_bot_unavailable')
  assert.equal(codeOf(asFailure(notFound)), 'private_failed')
})

test('our own codes pass through; anything else becomes one plain failure', () => {
  const ours = fail('private_host_changed', 'blocked')

  assert.equal(asFailure(ours), ours)
  assert.equal(
    codeOf(asFailure(buildAtlasError('off', 'mexerica_private_rooms_disabled'))),
    'private_unavailable',
  )
  assert.equal(codeOf(asFailure(buildAtlasError('full', 'private_room_full'))), 'private_room_full')
  for (const raw of [
    new Error('socket hang up'),
    'boom',
    buildAtlasError('x', 'internal_error'),
    buildAtlasError('Only the person can do this', 'private_room_person_only'),
  ])
    assert.equal(codeOf(asFailure(raw)), 'private_failed')
})
