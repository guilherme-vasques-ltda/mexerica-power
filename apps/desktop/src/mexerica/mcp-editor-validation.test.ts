import assert from 'node:assert/strict'
import { test } from 'node:test'

import { invalidMcpField } from './mcp-editor-validation.ts'

const draft = { name: 'my-mcp', url: 'https://example.com/mcp', headers: [] }

test('MCP identifiers match team server limits and reserved namespaces', () => {
  for (const name of ['Example Tools', '_start', 'á', 'a.b', 'x'.repeat(65), ' ']) {
    assert.equal(invalidMcpField({ ...draft, name }), 'name')
  }
  for (const name of ['NUPHOS-tools_test', 'nuphos-credentials', 'nuphos-desktop']) {
    assert.equal(invalidMcpField({ ...draft, name }), 'reserved')
  }
  for (const name of [' 3_my-tools ', 'x'.repeat(64)]) {
    assert.equal(invalidMcpField({ ...draft, name }), null)
  }
})

test('MCP URLs reject invalid or sensitive parts and leave private network policy to the server', () => {
  for (const url of [
    'https://',
    'file:///example',
    'https://user@example.com',
    `${draft.url}?a`,
    `${draft.url}#a`,
  ]) {
    assert.equal(invalidMcpField({ ...draft, url }), 'url')
  }
  assert.equal(invalidMcpField({ ...draft, url: 'http://example.local/mcp' }), null)
})

test('headers are optional, allow saved values, and reject invalid or duplicate rows', () => {
  const row = { name: 'X-Test', value: '', saved: false }

  assert.equal(invalidMcpField({ ...draft, headers: [{ ...row, saved: true }] }), null)
  assert.equal(invalidMcpField({ ...draft, headers: [{ ...row, name: '' }] }), null)
  for (const headers of [
    [row],
    [{ ...row, value: 'a', name: '' }],
    [{ ...row, value: 'a', name: 'Host' }],
    [{ ...row, value: 'a\nb' }],
    [{ ...row, value: 'a'.repeat(4097) }],
    [
      { ...row, value: 'a' },
      { ...row, name: 'x-test', value: 'b' },
    ],
  ]) {
    assert.equal(invalidMcpField({ ...draft, headers }), 'headers')
  }
})
