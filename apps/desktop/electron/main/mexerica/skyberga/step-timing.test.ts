// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { timingRows } from './step-timing.ts'

test('timing separates nested phases, sibling overlap, and remaining time', () => {
  const rows = timingRows('job', 0, 30, [
    { name: 'queue.prior_work', from: 0, to: 2, depth: 0 },
    { name: 'verify.before_send', from: 4, to: 16, depth: 1 },
    { name: 'read.capture', from: 6, to: 12, depth: 2 },
    { name: 'wait.target', from: 9, to: 14, depth: 2 },
    { name: 'read.capture', from: 17, to: 20, depth: 1 },
  ])

  assert.deepEqual(rows, [
    { name: 'job.queue.prior_work', count: 1, ms: 2 },
    { name: 'job.verify.before_send', count: 1, ms: 4 },
    { name: 'job.read.capture', count: 2, ms: 6 },
    { name: 'job.wait.target', count: 1, ms: 2 },
    { name: 'job.unassigned', count: 1, ms: 13 },
    { name: 'job.overlap', count: 1, ms: 3 },
    { name: 'job.wall', count: 1, ms: 30 },
  ])
  assert.equal(
    rows.slice(0, -1).reduce((sum, row) => sum + row.ms, 0),
    30,
  )
})
