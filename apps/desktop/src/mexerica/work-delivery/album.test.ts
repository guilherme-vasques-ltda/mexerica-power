import assert from 'node:assert/strict'
import { test } from 'node:test'

import { albumBySource, imageIsNew, recordAlbumPage } from './album.ts'

const parent = {
  id: 'parent-image',
  groupId: 'p-group',
  sessionId: 'work',
  fileName: 'chart.png',
  source: 'Parent',
  contentType: 'image/png',
  receivedAt: '2026-01-01T01:00:00Z',
  expiresAt: '2026-01-02T01:00:00Z',
}
const child = {
  ...parent,
  id: 'child-image',
  sessionId: 'sub-task',
  groupId: 's-group',
  source: 'Child',
}

test('keeps same names in separate sources and excludes overlapping or expired rows', () => {
  const expired = { ...parent, id: 'expired', expiresAt: '2026-01-01T01:00:00Z' }

  assert.deepEqual(
    albumBySource([parent, child, parent, expired], Date.parse('2026-01-01T02:00:00Z')),
    [[parent], [child]],
  )
})

test('records only opened pages and preserves unseen images for later visits', () => {
  const first = Date.parse('2026-01-01T00:59:59Z')
  const empty = recordAlbumPage(null, [], first)
  const opened = recordAlbumPage(empty, [parent], first + 2000)

  assert.equal(imageIsNew(parent, null), false)
  assert.equal(imageIsNew(parent, empty), true)
  assert.equal(imageIsNew(parent, opened), false)
  assert.equal(imageIsNew(child, opened), true)
})
