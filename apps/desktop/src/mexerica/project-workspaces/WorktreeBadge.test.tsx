// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, status, renderUi } from './ui-test-fixtures.tsx'
import { WorktreeBadge } from './WorktreeBadge.tsx'

test('shows branch, distance, changes and an accessible management action', async () => {
  let opened = false

  await renderUi(
    <WorktreeBadge
      record={record}
      status={status}
      onOpen={() => {
        opened = true
      }}
    />,
    async ({ body, click }) => {
      assert.match(body.textContent, /mep\/task-a13f82c4/)
      assert.match(body.textContent, /↑3 ↓1/)
      assert.match(body.textContent, /4 changes/)
      await click('Manage worktree')
      assert.equal(opened, true)
    },
  )
})
