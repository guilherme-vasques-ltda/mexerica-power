import assert from 'node:assert/strict'
import { test } from 'node:test'

import { privateLink } from './privateLink.ts'

test('a public address is not a private link', () => {
  assert.equal(privateLink('https://example.com/a'), false)
  assert.equal(privateLink('http://news.example.org/path?q=1'), false)
})

test('user info, a bare host, localhost and a private address stay here', () => {
  for (const address of [
    'https://user:secret@example.com/a',
    'https://printer/jobs',
    'http://localhost/a',
    'http://localhost./a',
    'https://files.local/a',
    'https://board.internal/a',
    'https://nas.lan/a',
    'http://10.1.2.3/a',
    'http://127.0.0.1/a',
    'http://192.168.1.9/a',
    'http://172.16.0.4/a',
    'http://169.254.1.1/a',
    'http://0.0.0.0/a',
    'http://[::1]/a',
    'http://[fe80::1]/a',
    'http://[fc00::1]/a',
    'not an address',
  ])
    assert.equal(privateLink(address), true, address)
})

test('a public address that only looks private is still public', () => {
  assert.equal(privateLink('https://10.example.com/a'), false)
  assert.equal(privateLink('https://172.15.0.1.example.net/a'), false)
  assert.equal(privateLink('http://8.8.8.8/a'), false)
  assert.equal(privateLink('http://[2001:db8::1]/a'), false)
})
