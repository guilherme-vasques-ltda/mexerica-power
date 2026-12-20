// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, status } from '../project-workspaces/ui-test-fixtures.tsx'
import { WorktreeActions } from '../project-workspaces/WorktreeActions.tsx'

import { setTurnChangesEnabled } from './preference.ts'
import { renderUi } from './ui-test-fixtures.tsx'

function actions(onChanges: () => Promise<void>) {
  return (
    <WorktreeActions
      record={record}
      status={status}
      onClose={() => {}}
      onNew={() => {}}
      onTerminal={() => Promise.resolve()}
      onRefresh={() => Promise.resolve()}
      onAction={() => Promise.resolve(true)}
      onChanges={onChanges}
    />
  )
}

test('the entry button opens the panel and hides when the preference is off', async () => {
  let opened = 0

  await renderUi(
    actions(() => {
      opened += 1

      return Promise.resolve()
    }),
    async ({ click }) => {
      await click('What the Bot changed')
      assert.equal(opened, 1)
    },
  )

  await renderUi(
    actions(() => Promise.resolve()),
    async ({ body }) => {
      assert.equal(
        [...body.querySelectorAll('button')].some(
          (button) => button.textContent?.trim() === 'What the Bot changed',
        ),
        false,
      )
    },
    undefined,
    () => setTurnChangesEnabled(false),
  )
})
