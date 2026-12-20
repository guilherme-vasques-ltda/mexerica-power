import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAX_AUTO_FIXES, prWatchOn, prWatchText, watchedPull } from './prWatch.ts'

import type { SessionResource } from '../../api/session-resource-types'

const pull = (extra: Partial<SessionResource> = {}): SessionResource => ({
  id: 'r1',
  provider: 'github',
  title: 'Fix the menu',
  url: 'https://github.com/acme/app/pull/12',
  state: 'open',
  number: 12,
  linkedAt: '2026-12-20T10:00:00.000Z',
  watch: { enabled: true, status: 'watching', attempts: 0 },
  ...extra,
})

test('only an open GitHub pull request with a watch from the server shows one', () => {
  assert.deepEqual(watchedPull(pull()), { enabled: true, status: 'watching', attempts: 0 })
  assert.equal(watchedPull(pull({ watch: undefined })), null)
  assert.equal(watchedPull(pull({ state: 'merged' })), null)
  assert.equal(watchedPull(pull({ kind: 'issue' })), null)
  assert.equal(watchedPull(pull({ provider: 'gitlab' })), null)
})

test('each state reads as a person would say it', () => {
  assert.equal(
    prWatchText({ enabled: true, status: 'watching', attempts: 0 }),
    'Watching the review…',
  )
  assert.equal(
    prWatchText({ enabled: true, status: 'fixing', attempts: 1 }),
    `Fixing a failure (1/${String(MAX_AUTO_FIXES)})`,
  )
  assert.equal(
    prWatchText({ enabled: true, status: 'green', attempts: 0 }),
    'All green · ready to approve',
  )
  assert.equal(
    prWatchText({ enabled: true, status: 'paused', attempts: 3 }),
    'Review watch paused · needs you',
  )
  assert.equal(prWatchText({ enabled: false, status: 'paused', attempts: 0 }), 'Review watch off')
})

test('the switch is on only while the watch runs, so a paused watch resumes from it', () => {
  assert.equal(prWatchOn({ enabled: true, status: 'fixing', attempts: 2 }), true)
  assert.equal(prWatchOn({ enabled: true, status: 'paused', attempts: 3 }), false)
  assert.equal(prWatchOn({ enabled: false, status: 'paused', attempts: 0 }), false)
})
