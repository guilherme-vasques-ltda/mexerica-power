import assert from 'node:assert/strict'
import { test } from 'node:test'

import { driveRequest } from '../paths.ts'

test('all six source watch operations use the selected team and validate watch IDs', () => {
  const path = '/agent/teams/team/drive/source-watches'
  const id = 'watch-1'
  const item = `${path}/${id}`
  const input = {
    botId: 'bot',
    documentIds: ['doc'],
    statement: 'Returns within 30 days.',
    url: 'https://example.org/',
    service: 'exa' as const,
  }
  const approval = { documentId: 'doc', revision: 'r', version: 2, sequence: 1 }

  assert.deepEqual(driveRequest('team', { kind: 'sourceWatches' }), { method: 'GET', path })
  assert.deepEqual(driveRequest('team', { kind: 'sourceWatch', id }), { method: 'GET', path: item })
  assert.deepEqual(driveRequest('team', { kind: 'createSourceWatch', input }), {
    method: 'POST',
    path,
    body: input,
  })
  assert.deepEqual(driveRequest('team', { kind: 'checkSourceWatch', id, revision: 'r' }), {
    method: 'POST',
    path: `${item}/check`,
    body: { revision: 'r' },
  })
  assert.deepEqual(driveRequest('team', { kind: 'approveSourceWatch', id, approval }), {
    method: 'POST',
    path: `${item}/approve`,
    body: approval,
  })
  assert.deepEqual(driveRequest('team', { kind: 'stopSourceWatch', id }), {
    method: 'DELETE',
    path: item,
  })
  assert.throws(() => driveRequest('team', { kind: 'stopSourceWatch', id: '../other' }))
})
