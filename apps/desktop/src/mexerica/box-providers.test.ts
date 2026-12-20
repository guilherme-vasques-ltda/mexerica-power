import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBoxProviders } from './box-providers.ts'

/** What a server with instabox answers today (backend box-drivers/providers.ts INSTABOX_PROVIDER). */
const INSTABOX = {
  id: 'instabox',
  actions: [
    'pause',
    'resume',
    'snapshot',
    'list_snapshots',
    'delete_snapshot',
    'restore',
    'resize',
  ],
  ephemeral: false,
  macos: false,
  desktop: true,
}

test('reads the providers a current server announces', () => {
  assert.deepEqual(parseBoxProviders({ boxProviders: [INSTABOX] }), [INSTABOX])
})

test('a server from before the list announces no providers', () => {
  assert.deepEqual(parseBoxProviders({}), [])
  assert.deepEqual(parseBoxProviders({ boxProviders: 'instabox' }), [])
})

test('a newer server’s extra fields and unknown actions do not break the list', () => {
  const later = { ...INSTABOX, actions: [...INSTABOX.actions, 'teleport', 7], region: 'x' }

  assert.deepEqual(parseBoxProviders({ boxProviders: [later, { actions: [] }, null] }), [
    { ...INSTABOX, actions: [...INSTABOX.actions, 'teleport'] },
  ])
})
