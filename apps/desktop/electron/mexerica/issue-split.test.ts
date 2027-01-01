import assert from 'node:assert/strict'
import test from 'node:test'

import { cancelSplit, splitAware } from './issue-split.ts'

test('only a split waits longer and can be stopped', async () => {
  assert.equal(await splitAware({ kind: 'projectIssues' }, async (ms) => ms), 30_000)
  const asked = splitAware(
    { kind: 'projectIssueSplit', requestId: 'one' },
    (ms, cancel) =>
      new Promise((resolve) => {
        cancel?.addEventListener('abort', () => resolve(`stopped after ${ms}`))
      }),
  )

  cancelSplit({ kind: 'projectIssueSplitCancel', projectId: 'p', requestId: 'one' })
  assert.equal(await asked, 'stopped after 90000')
})
