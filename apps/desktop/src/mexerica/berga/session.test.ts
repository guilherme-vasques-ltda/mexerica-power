import assert from 'node:assert/strict'
import test from 'node:test'

import { ownsPermissionMode } from '../../components/agent/panel/permissionModeMenu.ts'
import { sessionActionGates } from '../../components/agent/panel/sessionActions.ts'

test('the fixed personal chat stays writable but has no rename, archive or full access', () => {
  const personal = {
    sessionId: 'private',
    openedAt: 1,
    readOnly: false,
    canManage: true,
    berga: true,
  }

  assert.equal(ownsPermissionMode(personal), false)
  assert.deepEqual(sessionActionGates(personal), {
    saved: true,
    canRename: false,
    canArchive: false,
    watching: undefined,
  })
  assert.equal(ownsPermissionMode({ ...personal, berga: false }), true)
})
