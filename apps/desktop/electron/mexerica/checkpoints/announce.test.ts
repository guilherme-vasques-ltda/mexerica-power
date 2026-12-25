// From which announcement the app keeps rounds (MEP-1488): only a server that stores each round's
// key on its reply (`turnUndo` 2 or later). An older one, or none, keeps no new copy.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { serverKeepsTurnKeys } from '../../../shared/mexerica/turn-undo.ts'

test('rounds are kept only from turnUndo 2', () => {
  for (const older of [undefined, null, 0, 1, '2', Number.NaN, {}]) {
    assert.equal(serverKeepsTurnKeys(older), false, String(older))
  }
  assert.equal(serverKeepsTurnKeys(2), true)
  assert.equal(serverKeepsTurnKeys(3), true)
})
