import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCloneStates } from '../../../../shared/mexerica/project-clone.ts'

test('clone states read back only valid entries, keeping the failure kind', () => {
  assert.deepEqual(
    parseCloneStates([
      { fullName: 'acme/app', state: 'cloning' },
      { fullName: 'acme/app', state: 'ready', kind: 'auth' },
      { fullName: 'acme/other', state: 'failed', kind: 'auth' },
      { fullName: 'acme/other', state: 'failed', kind: 'made-up' },
      { fullName: '../evil', state: 'ready' },
      { fullName: 'acme/app', state: 'odd' },
      null,
    ]),
    [
      { fullName: 'acme/app', state: 'cloning' },
      { fullName: 'acme/app', state: 'ready' },
      { fullName: 'acme/other', state: 'failed', kind: 'auth' },
      { fullName: 'acme/other', state: 'failed' },
    ],
  )
  assert.deepEqual(parseCloneStates('x'), [])
})
