import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parsePermissions } from './permissions.ts'

const row = { id: 'p1', kind: 'save_folder', target: '/Users/ana/Reports', current: true }

test('the list is read with care: what this app does not know is left out', () => {
  assert.deepEqual(
    parsePermissions({
      state: 'ready',
      runtimeId: 'local_u_d',
      permissions: [row, { ...row, kind: 'run_command' }, { ...row, target: 7 }, null],
    }),
    { state: 'ready', runtimeId: 'local_u_d', permissions: [row] },
  )
  // Only a server that says it can rehearse gets the button.
  assert.equal(
    parsePermissions({ state: 'ready', permissions: [], rehearsal: true })?.rehearsal,
    true,
  )
  assert.equal(
    parsePermissions({ state: 'ready', permissions: [], rehearsal: 1 })?.rehearsal,
    undefined,
  )
  assert.equal(
    parsePermissions({ state: 'ready', permissions: [{ ...row, current: undefined }] })
      ?.permissions[0]?.current,
    false,
  )
})

test('an unknown state never promises that the list applies', () => {
  assert.equal(parsePermissions({ state: 'later', permissions: [] })?.state, 'not_applied')
  for (const value of [null, {}, { state: 'ready' }, { permissions: [] }])
    assert.equal(parsePermissions(value), null)
})
