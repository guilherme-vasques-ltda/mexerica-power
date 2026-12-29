// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_DESTINATION } from './contract.ts'
import { destinationApps, releaseTargets, sharedLine } from './destinations.ts'

import type { DeviceDestination } from './contract.ts'

const item = (over: Partial<DeviceDestination> = {}): DeviceDestination => ({
  id: 'cal-1',
  title: 'Trabalho',
  isDefault: false,
  local: true,
  released: false,
  ...over,
})

test('a calendar or list not kept on this Mac alone shows the shared line; a local one does not', () => {
  assert.equal(sharedLine('calendar', item()), null)
  assert.equal(sharedLine('reminders', item()), null)
  assert.equal(
    sharedLine('calendar', item({ local: false })),
    'If this calendar is shared, whoever has access sees what the Agent creates.',
  )
  assert.equal(
    sharedLine('reminders', item({ local: false })),
    'If this list is shared, whoever has access sees what the Agent creates.',
  )
  assert.equal(sharedLine('notes', item({ local: false })), null, 'a shared folder is never listed')
})

test('checking the default saves the marker, not its id; unchecking it takes back both', () => {
  assert.deepEqual(releaseTargets(item({ isDefault: true }), true), [DEFAULT_DESTINATION])
  assert.deepEqual(releaseTargets(item({ isDefault: true }), false), [DEFAULT_DESTINATION, 'cal-1'])
  assert.deepEqual(releaseTargets(item(), true), ['cal-1'])
  assert.deepEqual(releaseTargets(item(), false), ['cal-1'])
})

test('only Calendar, Reminders and Notes, offered with writes, get a list to check', () => {
  assert.deepEqual(
    destinationApps([
      { app: 'calendar', platforms: ['macos'], write: true },
      { app: 'reminders', platforms: ['macos'], write: false },
      { app: 'notes', platforms: ['macos'], write: true },
      { app: 'contacts', platforms: ['macos'], write: true },
    ]),
    ['calendar', 'notes'],
  )
})
