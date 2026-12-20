// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi } from './ui-test-fixtures.tsx'

import type { WorkspaceSelection } from './contract.ts'

test('offers the current folder, a new branch and an unbound worktree, and disables remote selection', async () => {
  const chosen: WorkspaceSelection[] = []
  const props = {
    teamId: 'selector',
    folder: '/source',
    onSelect: (value: WorkspaceSelection) => chosen.push(value),
    onCommands: () => {},
  }

  await renderUi(
    async () => {
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      return <WorktreeSelector {...props} />
    },
    async ({ body, click, render }) => {
      await click('Conversation workspace')
      const options = [...body.querySelectorAll('[role=option]')]

      assert.deepEqual(
        options.map((option) => option.textContent?.trim()),
        ['Current folder', 'New isolated copy', record.branch],
      )
      await act(async () => {
        options[1].dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
        )
        options[1].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
        await Promise.resolve()
      })
      assert.deepEqual(chosen, [{ mode: 'worktree', branchSlug: 'task' }])
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      await render(
        <WorktreeSelector
          {...props}
          selection={{ mode: 'worktree', branchSlug: '-bad' }}
          preparing
          disabled
        />,
      )
      assert.equal(body.querySelector<HTMLButtonElement>('[role=combobox]')?.disabled, true)
      assert.equal(
        body.querySelector('input[aria-label="Isolated copy name"]')?.getAttribute('aria-invalid'),
        'true',
      )
      assert.match(body.textContent, /Preparing isolated copy/)
      assert.match(body.textContent, /From main/)
      assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /Use letters/)
    },
    (channel) =>
      Promise.resolve(
        channel === 'project-workspaces:list'
          ? [{ ...record, sessionId: null }]
          : channel === 'project-workspaces:project'
            ? { id: 'project', projectKey: 'key', path: '/source', baseBranch: 'main' }
            : true,
      ),
  )
})
