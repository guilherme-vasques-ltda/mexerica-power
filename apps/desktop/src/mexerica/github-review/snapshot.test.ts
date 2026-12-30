// Copyright Guilherme Vasques Ltda. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reviewCompareUrls, reviewFreshness } from './snapshot.ts'

import type { ReviewSnapshot } from './snapshot.ts'

const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const updated = 'c'.repeat(40)
const snapshot: ReviewSnapshot = {
  revision: { base, head },
  capturedAt: 0,
  author: 'octocat',
  title: 'Fix search',
  description: 'Preserves the filter',
  changedFiles: 0,
  files: [],
  checks: [],
}

test('requires both exact commits and marks either change as outdated', () => {
  assert.deepEqual(reviewFreshness(snapshot, { baseSha: base.toUpperCase(), headSha: head }), {
    state: 'current',
  })
  assert.deepEqual(reviewFreshness(snapshot, { baseSha: updated, headSha: head }), {
    state: 'outdated',
    live: { base: updated, head },
  })
  assert.deepEqual(reviewFreshness(snapshot, { baseSha: base, headSha: updated }), {
    state: 'outdated',
    live: { base, head: updated },
  })
  assert.deepEqual(reviewFreshness(snapshot, undefined), { state: 'unknown' })
  assert.deepEqual(reviewFreshness(snapshot, { baseSha: updated, headSha: 'refs/heads/main' }), {
    state: 'unknown',
  })
  assert.deepEqual(reviewFreshness(snapshot, { baseSha: updated, headSha: `${head}\n` }), {
    state: 'unknown',
  })
})

test('compares only the changed commits with an exact GitHub repository path', () => {
  assert.deepEqual(
    reviewCompareUrls('octocat/test.repo', snapshot.revision, { base, head: updated }),
    [{ part: 'head', url: `https://github.com/octocat/test.repo/compare/${head}..${updated}` }],
  )
  assert.deepEqual(
    reviewCompareUrls('octocat/test.repo', snapshot.revision, { base: updated, head }),
    [{ part: 'base', url: `https://github.com/octocat/test.repo/compare/${base}..${updated}` }],
  )
  for (const invalid of [
    'https://evil.example/path',
    'octocat/..',
    'octocat/repo\n',
    'octocat/repo%2f..',
  ]) {
    assert.deepEqual(reviewCompareUrls(invalid, snapshot.revision, { base, head: updated }), [])
  }
  assert.deepEqual(
    reviewCompareUrls('octocat/test.repo', snapshot.revision, { base, head: `${head}/x` }),
    [],
  )
})
