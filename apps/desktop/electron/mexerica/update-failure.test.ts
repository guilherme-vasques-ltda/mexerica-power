import assert from 'node:assert/strict'
import { test } from 'node:test'

import { describeUpdateFailure } from './update-failure.ts'

test('a network error is offline in the check and the download', () => {
  for (const phase of ['check', 'download'] as const) {
    assert.equal(
      describeUpdateFailure(new Error('net::ERR_INTERNET_DISCONNECTED'), phase).reason,
      'offline',
    )
  }
})

test('a missing app-update.yml is a feed problem, not a connection one', () => {
  const failure = describeUpdateFailure(
    new Error("ENOENT: no such file or directory, open '/home/ana/app/resources/app-update.yml'"),
    'check',
  )

  assert.equal(failure.reason, 'feed')
  assert.ok(!failure.detail.includes('/home/ana/'))
})

test('an unsigned feed is a feed problem', () => {
  assert.equal(
    describeUpdateFailure(new Error('feed is not signed with the release key'), 'check').reason,
    'feed',
  )
})

test('other download and install failures keep their own reasons', () => {
  assert.equal(
    describeUpdateFailure(new Error('sha512 checksum mismatch'), 'download').reason,
    'download',
  )
  assert.equal(describeUpdateFailure(new Error('boom'), 'install').reason, 'install')
})

test('the detail is one short line', () => {
  assert.ok(describeUpdateFailure(new Error(`a\n${'x'.repeat(900)}`), 'check').detail.length <= 300)
})
