import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkApprovalCoverage, summarizeDraftChanges } from './draft-steps.ts'

import type { DraftStep } from './draft-steps.ts'

const changes: DraftStep = {
  kind: 'agent_step',
  key: 'change',
  title: 'Publish now',
  timeoutMinutes: 5,
  instructions: 'Run the command',
}
const review: DraftStep = {
  kind: 'human_approval',
  key: 'review',
  title: 'Check the deliverable',
  timeoutMinutes: 5,
  prompt: 'Is it ready?',
}
const last = { ...changes, key: 'last', title: 'Send notice' }

test('the check needs a marked Agent step and ignores the titles and removed steps', () => {
  assert.deepEqual(checkApprovalCoverage([changes], new Set()), { state: 'unmarked' })
  assert.deepEqual(checkApprovalCoverage([last], new Set([changes.key])), { state: 'unmarked' })
  assert.deepEqual(checkApprovalCoverage([review], new Set([review.key])), { state: 'unmarked' })
})

test('only a later human approval covers the last marked Agent step', () => {
  const marked = new Set([changes.key, last.key])

  assert.deepEqual(checkApprovalCoverage([changes, review, last], marked), {
    state: 'uncovered',
    start: 1,
    path: [review, last],
  })
  assert.deepEqual(checkApprovalCoverage([changes, last, review], marked), { state: 'covered' })
  assert.deepEqual(checkApprovalCoverage([changes, review, last], new Set([changes.key])), {
    state: 'covered',
  })
})

test('without an approval, the evidence is the full draft in its exact order', () => {
  assert.deepEqual(checkApprovalCoverage([last, changes], new Set([changes.key])), {
    state: 'uncovered',
    start: 0,
    path: [last, changes],
  })
})

test('the editor reports additions, removals and edits by step key without implying a reorder', () => {
  const edited = { ...changes, instructions: 'Review the delivery first' }
  const added = { ...review, key: 'new-approval' }

  assert.deepEqual(summarizeDraftChanges([changes, review, last], [added, edited, last]), {
    changes: [
      { step: added, kind: 'added' },
      { step: edited, kind: 'edited' },
      { step: review, kind: 'removed' },
    ],
    reordered: false,
  })
})

test('the editor detects a changed order and ignores whitespace the server trims', () => {
  assert.deepEqual(summarizeDraftChanges([changes, review], [review, changes]), {
    changes: [],
    reordered: true,
  })
  assert.deepEqual(
    summarizeDraftChanges([changes], [{ ...changes, title: ` ${changes.title} ` }]),
    { changes: [], reordered: false },
  )
})
