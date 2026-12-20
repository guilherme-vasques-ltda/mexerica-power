// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, status, renderUi } from './ui-test-fixtures.tsx'
import { WorktreeBadge } from './WorktreeBadge.tsx'

test('shows branch, plain changes and an accessible management action', async () => {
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
      const button = body.querySelector('button')!

      assert.match(body.textContent, /mep\/task-a13f82c4/)
      assert.match(body.textContent, /4 files changed/)
      assert.match(button.getAttribute('title') ?? '', /3 changes ready to add to the main project/)
      assert.match(button.getAttribute('title') ?? '', /1 update waiting from the main project/)
      await click('Manage isolated copy')
      assert.equal(opened, true)
    },
  )
})

test('shows files to fix and unavailable copies in plain words', async () => {
  await renderUi(
    <WorktreeBadge
      record={record}
      status={{
        ...status,
        conflicts: ['apps/site/readme.txt'],
        missing: true,
      }}
      onOpen={() => {}}
    />,
    async ({ body }) => {
      assert.match(body.textContent, /Files to fix/)
      assert.match(body.textContent, /Isolated copy unavailable/)
    },
  )
})
