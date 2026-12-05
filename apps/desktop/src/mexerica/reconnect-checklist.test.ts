import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reconnectLine } from './reconnect-checklist.ts'

const line = (category: string) => ({
  category,
  reason: 'server reason',
  nextAction: 'server step',
})

test('Mexerica lines are shown from the app text, with the plugins brand', () => {
  assert.deepEqual(reconnectLine(line('mexerica:plugins-connection')), {
    reason: 'Mexerica Plugins sign-ins are personal credentials and are not migrated',
    nextAction:
      'Connect this service again through Mexerica Plugins, then name it and choose again which Bots may use it',
  })
  for (const category of ['mexerica:connection-permissions', 'mexerica:voice-keys']) {
    const shown = reconnectLine(line(category))

    assert.notEqual(shown.reason, 'server reason')
    assert.notEqual(shown.nextAction, 'server step')
  }
})

test('every other line keeps the server text, also an unknown Mexerica one', () => {
  for (const category of ['credentials', 'connector:github', 'mexerica:something-new', 'toString'])
    assert.deepEqual(reconnectLine(line(category)), line(category))
})
