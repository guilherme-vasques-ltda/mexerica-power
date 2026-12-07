import assert from 'node:assert/strict'
import { test } from 'node:test'

import { visibleWorkspaceName } from './workspace-name.ts'

test('the untouched default team name is not shown beside an account', () => {
  assert.equal(visibleWorkspaceName('My workspace'), false)
  assert.equal(visibleWorkspaceName(null), false)
  assert.equal(visibleWorkspaceName(''), false)
  assert.equal(visibleWorkspaceName('Acme'), true)
})
