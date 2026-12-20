import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { renderUi } from './ui-test-fixtures.tsx'

import type { WorkspaceSelection } from './contract.ts'

const repo = (name: string) => ({ name, branch: 'main' })

async function pickNewCopy(repositories: { name: string; branch: string }[]) {
  const chosen: WorkspaceSelection[] = []
  const props = {
    teamId: 'sets',
    folder: '/projects',
    onSelect: (value: WorkspaceSelection) => chosen.push(value),
    onCommands: () => {},
  }

  await renderUi(
    async () => {
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      return <WorktreeSelector {...props} />
    },
    async ({ body, click, render }) => {
      await act(async () => {
        await Promise.resolve()
      })
      await click('Conversation workspace')
      const option = [...body.querySelectorAll('[role=option]')].find(
        (item) => item.textContent?.trim() === 'New isolated copy',
      )

      assert.ok(option)
      await act(async () => {
        option.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
        )
        option.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
        await Promise.resolve()
      })
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      await render(
        <WorktreeSelector
          {...props}
          selection={{ mode: 'worktree', branchSlug: 'task', repos: ['api'] }}
        />,
      )
      const boxes = [...body.querySelectorAll('[role=checkbox]')]

      assert.equal(boxes.length, repositories.length)
      assert.deepEqual(
        boxes.map((box) => box.getAttribute('aria-checked')),
        repositories.map((item) => String(item.name === 'api')),
      )
      assert.match(body.textContent, /Folders to include in the copy/)
      assert.match(
        body.querySelector('[role=alert]')?.textContent ?? '',
        /Check at least 2 folders/,
      )
      await act(async () => {
        ;(boxes[1] as unknown as HTMLElement).click()
        await Promise.resolve()
      })
    },
    (channel) => {
      if (channel === 'project-workspaces:list') return Promise.resolve([])
      if (channel === 'project-workspaces:repositories') return Promise.resolve(repositories)
      if (channel === 'project-workspaces:project')
        return Promise.resolve({ id: 'p', projectKey: 'k', path: '/projects', baseBranch: null })

      return Promise.resolve(true)
    },
  )

  return chosen
}

test('a folder with up to three repositories offers a copy with all of them checked', async () => {
  const chosen = await pickNewCopy(['api', 'site', 'app'].map(repo))

  assert.deepEqual(chosen, [
    { mode: 'worktree', branchSlug: 'task', repos: ['api', 'site', 'app'] },
    { mode: 'worktree', branchSlug: 'task', repos: ['api', 'site'] },
  ])
})

test('above three repositories none start checked', async () => {
  const chosen = await pickNewCopy(['api', 'site', 'app', 'docs'].map(repo))

  assert.deepEqual(chosen[0], { mode: 'worktree', branchSlug: 'task', repos: [] })
})
