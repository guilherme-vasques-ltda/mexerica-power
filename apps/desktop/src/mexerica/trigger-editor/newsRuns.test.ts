import assert from 'node:assert/strict'
import { test } from 'node:test'

import { newsRunLabel, shownNewsRuns } from './newsRuns.ts'

test('the latest five runs come newest first, and an older server has none', () => {
  const runs = Array.from({ length: 7 }, (_, index) => ({
    id: String(index),
    at: '2026-12-21T12:00:00Z',
  }))

  assert.deepEqual(
    shownNewsRuns(runs).map((run) => run.id),
    ['6', '5', '4', '3', '2'],
  )
  assert.deepEqual(shownNewsRuns(undefined), [])
})

test('each result reads differently, and an unknown one never as success', () => {
  const labels = (['news', 'no-news', 'failed', undefined] as const).map(newsRunLabel)

  assert.equal(new Set(labels).size, 4)
  assert.equal(newsRunLabel('later' as never), newsRunLabel(undefined))
})
