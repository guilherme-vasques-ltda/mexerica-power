// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCall } from './live-tools-schema.ts'

test('replacement is explicit and only available on Windows for text fields', () => {
  const type = { action: 'type', role: 'AXTextField', label: 'Address', text: 'New' }
  const replace = { ...type, replace: true }

  assert.deepEqual(readCall('act', replace, 'win32')?.step, {
    action: 'type_text',
    args: { text: 'New', replace: true },
  })
  assert.deepEqual(readCall('act', type, 'win32')?.step, {
    action: 'type_text',
    args: { text: 'New' },
  })
  for (const platform of ['darwin', 'linux'] as const)
    assert.equal(readCall('act', replace, platform), null)
  for (const role of ['AXSecureTextField', 'AXButton'])
    assert.equal(readCall('act', { ...replace, role }, 'win32'), null)
  assert.equal(readCall('act', { ...replace, replace: 'true' }, 'win32'), null)
  assert.equal(readCall('act', { ...replace, text: 'A\nB' }, 'win32'), null)
})

test('a screen redaction cannot be written back as a replacement', () => {
  const step = { action: 'type', role: 'AXTextArea', label: 'Document', replace: true }

  for (const text of ['Call [redacted] tomorrow', 'First line\nCall [REDACTED]\nLast line'])
    assert.equal(readCall('act', { ...step, text }, 'win32'), null)
})
