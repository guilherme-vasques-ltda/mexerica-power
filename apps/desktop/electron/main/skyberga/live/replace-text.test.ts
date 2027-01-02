// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCall } from './live-tools-schema.ts'

test('replacement is explicit and only available on Windows and Mac for text fields', () => {
  const type = { action: 'type', role: 'AXTextField', label: 'Address', text: 'New' }
  const replace = { ...type, replace: true }

  for (const platform of ['win32', 'darwin'] as const) {
    assert.deepEqual(readCall('act', replace, platform)?.step, {
      action: 'type_text',
      args: { text: 'New', replace: true },
    })
    assert.deepEqual(readCall('act', type, platform)?.step, {
      action: 'type_text',
      args: { text: 'New' },
    })
    for (const role of ['AXSecureTextField', 'AXButton'])
      assert.equal(readCall('act', { ...replace, role }, platform), null)
    assert.equal(readCall('act', { ...replace, replace: 'true' }, platform), null)
    assert.equal(readCall('act', { ...replace, text: 'A\nB' }, platform), null)
  }
  assert.equal(readCall('act', replace, 'linux'), null)
})

test('a screen redaction cannot be written back as a replacement', () => {
  const step = { action: 'type', role: 'AXTextArea', label: 'Document', replace: true }

  for (const text of ['Call [redacted] tomorrow', 'First line\nCall [REDACTED]\nLast line'])
    for (const platform of ['win32', 'darwin'] as const)
      assert.equal(readCall('act', { ...step, text }, platform), null)
})
