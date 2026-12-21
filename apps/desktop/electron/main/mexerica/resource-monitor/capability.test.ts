import assert from 'node:assert/strict'
import { test } from 'node:test'

import { monitorCapability } from './capability.ts'

test('an app uses only the explicit version-one offer; old or disabled servers do not enable it', () => {
  assert.equal(monitorCapability({ botResourceMonitor: 1 }), true)
  for (const value of [null, {}, { botResourceMonitor: false }, { botResourceMonitor: 2 }])
    assert.equal(monitorCapability(value), false)
})
