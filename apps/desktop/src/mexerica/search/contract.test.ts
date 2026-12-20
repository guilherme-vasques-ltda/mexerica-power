// Original clean-room tests for Mexerica (MEP-898).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { messageSearchRequest } from '../../../shared/mexerica/message-search.ts'

test('builds allowlisted GET /mexerica-search/messages URL and clamps limit', () => {
  const req = messageSearchRequest('64b5f1c2e4b0a1d2c3e4f501', {
    q: '  deploy prod  ',
    ownerId: '64b5f1c2e4b0a1d2c3e4f502',
    match: 'attachment',
    archived: 'include',
    limit: 500,
    cursor: 'abc123',
  })

  assert.equal(req.method, 'GET')
  const url = new URL(req.path, 'https://example.test')

  assert.equal(url.pathname, '/mexerica-search/messages')
  assert.equal(url.searchParams.get('teamId'), '64b5f1c2e4b0a1d2c3e4f501')
  assert.equal(url.searchParams.get('q'), 'deploy prod')
  assert.equal(url.searchParams.get('ownerId'), '64b5f1c2e4b0a1d2c3e4f502')
  assert.equal(url.searchParams.get('match'), 'attachment')
  assert.equal(url.searchParams.get('archived'), 'include')
  assert.equal(url.searchParams.get('limit'), '50')
  assert.equal(url.searchParams.get('cursor'), 'abc123')
})

test('rejects invalid teamId, empty query, bad match filter, or oversized cursor', () => {
  assert.throws(() => messageSearchRequest('../bad', { q: 'hello' }))
  assert.throws(() => messageSearchRequest('team1', { q: '   ' }))
  assert.throws(() => messageSearchRequest('team1', { q: 'hello', match: 'evil' as never }))
  assert.throws(() => messageSearchRequest('team1', { q: 'hello', cursor: 'x'.repeat(257) }))
})
