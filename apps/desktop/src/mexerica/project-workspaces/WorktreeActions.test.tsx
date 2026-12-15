// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, renderUi, status } from './ui-test-fixtures.tsx'

import type { WorktreeAction } from './contract.ts'

test('shows conflict paths and blocks merge and removal while a rebase is incomplete', async () => {
  const requested: WorktreeAction[] = []

  await renderUi(
    async () => {
      const { WorktreeActions } = await import('./WorktreeActions.tsx')

      return (
        <WorktreeActions
          record={record}
          status={{ ...status, operation: 'rebase', conflicts: ['apps/site/readme.txt'] }}
          onClose={() => {}}
          onNew={() => {}}
          onTerminal={() => Promise.resolve()}
          onRefresh={() => Promise.resolve()}
          onAction={(action) => {
            requested.push(action)

            return Promise.resolve(true)
          }}
        />
      )
    },
    async ({ body, click }) => {
      assert.match(body.textContent, /apps\/site\/readme.txt/)
      assert.doesNotMatch(body.textContent, /Discard worktree|Merge into base branch/)
      const next = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Continue rebase',
      )!

      assert.equal(next.disabled, true)
      await click('Abort rebase')
      assert.deepEqual(requested, ['abort'])
    },
  )
})
