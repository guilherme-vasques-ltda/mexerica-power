// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  addCitation,
  clearCitations,
  getCitations,
  removeCitation,
  restoreCitations,
  subscribeCitations,
  updateCitationComment,
} from './citationStore.ts'

test('citationStore isolates citations strictly by draftKey', () => {
  const keyA = 'test-draft-a'
  const keyB = 'test-draft-b'

  clearCitations(keyA)
  clearCitations(keyB)

  addCitation(
    keyA,
    { source: { kind: 'file', filePath: 'a.ts', startLine: 1, endLine: 2 }, excerpt: 'line 1' },
    { id: 'a1', now: 10 },
  )
  addCitation(
    keyB,
    { source: { kind: 'file', filePath: 'b.ts', startLine: 5, endLine: 5 }, excerpt: 'line 5' },
    { id: 'b1', now: 20 },
  )

  assert.equal(getCitations(keyA).length, 1)
  assert.equal(getCitations(keyA)[0]?.id, 'a1')
  assert.equal(getCitations(keyB).length, 1)
  assert.equal(getCitations(keyB)[0]?.id, 'b1')
  assert.equal(getCitations(undefined).length, 0)

  clearCitations(keyA)
  assert.equal(getCitations(keyA).length, 0)
  assert.equal(getCitations(keyB).length, 1)

  clearCitations(keyB)
})

test('citationStore deduplicates identical source+excerpt and notifies subscribers', () => {
  const key = 'test-draft-dedupe'

  clearCitations(key)
  let notifications = 0
  const unsub = subscribeCitations(() => {
    notifications += 1
  })

  try {
    const first = addCitation(
      key,
      { source: { kind: 'file', filePath: 'x.ts', startLine: 2, endLine: 4 }, excerpt: 'foo' },
      { id: 'first', now: 100 },
    )
    const second = addCitation(
      key,
      {
        source: { kind: 'file', filePath: 'x.ts', startLine: 2, endLine: 4 },
        excerpt: 'foo',
        comment: 'Check this',
      },
      { id: 'second', now: 200 },
    )

    assert.equal(first?.id, 'first')
    assert.equal(second?.id, 'first')
    assert.equal(getCitations(key).length, 1)
    assert.equal(getCitations(key)[0]?.comment, 'Check this')
    assert.equal(getCitations(key)[0]?.createdAt, 200)

    updateCitationComment(key, 'first', 'Updated note')
    assert.equal(getCitations(key)[0]?.comment, 'Updated note')

    const removed = clearCitations(key)

    assert.equal(removed.length, 1)
    assert.equal(getCitations(key).length, 0)

    restoreCitations(key, removed)
    assert.equal(getCitations(key).length, 1)

    removeCitation(key, 'first')
    assert.equal(getCitations(key).length, 0)
    assert.ok(notifications >= 5)
  } finally {
    unsub()
    clearCitations(key)
  }
})
