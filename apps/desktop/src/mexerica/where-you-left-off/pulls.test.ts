import assert from 'node:assert/strict'
import test from 'node:test'

import { pullNews } from './pulls.ts'

import type { SessionResource } from '../../api/session-resource-types'

const LEFT = Date.parse('2026-12-22T12:00:00Z')
const BEFORE = '2026-12-22T11:00:00.000Z'
const AFTER = '2026-12-22T12:40:00.000Z'
const watch = (status: 'watching' | 'fixing' | 'green' | 'paused', updatedAt?: string) => ({
  enabled: true,
  status,
  attempts: 0,
  updatedAt,
})
const pull = (over: Partial<SessionResource> = {}): SessionResource => ({
  id: 'p1',
  provider: 'github',
  title: 'Close November',
  url: 'https://github.com/a/b/pull/7',
  state: 'open',
  number: 7,
  linkedAt: BEFORE,
  ...over,
})
const said = (over: Partial<SessionResource>) => pullNews([pull(over)], LEFT).map((n) => n.what)

test('says what happened after the person left, with its own time', () => {
  assert.deepEqual(said({ state: 'merged', mergedAt: AFTER }), ['merged'])
  assert.deepEqual(said({ watch: watch('green', AFTER) }), ['passed'])
  assert.deepEqual(said({ watch: watch('fixing', AFTER), health: 'checks_failed' }), ['failed'])
  assert.deepEqual(said({ watch: watch('paused', AFTER), health: 'checks_failed' }), ['failed'])
  assert.deepEqual(said({ linkedAt: AFTER }), ['linked'])
  assert.equal(pullNews([pull({ watch: watch('green', AFTER) })], LEFT)[0]?.at, Date.parse(AFTER))
})

test('what was already so when the person left is not news', () => {
  assert.deepEqual(said({}), [])
  assert.deepEqual(said({ state: 'merged', mergedAt: BEFORE }), [])
  assert.deepEqual(said({ watch: watch('green', BEFORE) }), [])
})

test('what the server cannot date or no longer holds is not said', () => {
  assert.deepEqual(said({ state: 'merged' }), [], 'an older server sends no time')
  assert.deepEqual(said({ state: 'closed' }), [])
  assert.deepEqual(said({ watch: watch('green') }), [])
  assert.deepEqual(said({ watch: watch('green', AFTER), health: 'conflict' }), [])
  assert.deepEqual(said({ watch: { ...watch('green', AFTER), enabled: false } }), [])
  assert.deepEqual(said({ watch: watch('watching', AFTER), health: 'checks_failed' }), [])
})

test('a previous green watch cannot override the latest check coverage', () => {
  const watched = { watch: watch('green', AFTER) }
  const review = { sha: 'head', blockers: [] }

  assert.deepEqual(said({ ...watched, pullReview: { ...review, checksSettled: true } }), ['passed'])
  assert.deepEqual(said({ ...watched, pullReview: { ...review, checksSettled: false } }), [])
  assert.deepEqual(said({ ...watched, pullReview: review }), [])
})

test('only GitHub pull requests', () => {
  assert.deepEqual(said({ provider: 'linear', linkedAt: AFTER }), [])
  assert.deepEqual(said({ kind: 'issue', linkedAt: AFTER }), [])
})
