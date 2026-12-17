// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasUpdate, isComponentId } from '../../../shared/mexerica/plugin-components.ts'

test('an update is offered only for a newer version of an installed component', () => {
  assert.equal(hasUpdate({ id: 'whatsapp-bridge', installed: '0.1.0', latest: '0.2.0' }), true)
  assert.equal(hasUpdate({ id: 'whatsapp-bridge', installed: '0.10.0', latest: '0.9.0' }), false)
  assert.equal(hasUpdate({ id: 'whatsapp-bridge', installed: '0.2.0', latest: '0.2.0' }), false)
  assert.equal(hasUpdate({ id: 'whatsapp-bridge', latest: '0.2.0' }), false)
  assert.equal(hasUpdate({ id: 'whatsapp-bridge', installed: '0.2.0' }), false)
})

test('only known components reach the main process', () => {
  assert.equal(isComponentId('whatsapp-bridge'), true)
  for (const value of ['../x', 'whatsapp', '', null, 1]) assert.equal(isComponentId(value), false)
})
