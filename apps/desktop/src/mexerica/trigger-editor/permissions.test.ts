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
    { state: 'ready', runtimeId: 'local_u_d', permissions: [row], leftOut: [] },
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

test('a step left out can be allowed only when its folder or site is known', () => {
  const at = '2026-12-22T11:00:00.000Z'
  const no = { unanswered: false, allowed: false }
  const parsed = parsePermissions({
    state: 'ready',
    permissions: [],
    leftOut: [
      {
        id: 'r1',
        at,
        steps: [
          { kind: 'save_folder', target: '/Users/ana/R', unanswered: true, allowed: true },
          { kind: 'save_folder', target: 7 },
          { kind: 'run_command', target: 'x' },
          null,
        ],
      },
      { id: 'r2', at: 'soon', steps: [{}] },
      { id: 'r3', at, steps: [] },
      null,
    ],
  })

  assert.deepEqual(parsed?.leftOut, [
    {
      id: 'r1',
      at,
      steps: [
        { kind: 'save_folder', target: '/Users/ana/R', unanswered: true, allowed: true },
        { kind: 'save_folder', ...no },
        no,
        no,
      ],
    },
  ])
})
