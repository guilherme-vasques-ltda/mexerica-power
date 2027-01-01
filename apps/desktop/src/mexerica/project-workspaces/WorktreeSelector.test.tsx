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

test('a second request and a one-shot preparation stay visible after repository discovery', async () => {
  const selected: WorkspaceSelection[] = []
  const repositories = Promise.withResolvers<{ name: string; branch: string }[]>()
  const seed = { mode: 'worktree' as const, branchSlug: 'test' }
  const props = {
    teamId: 'pair',
    folder: '/source',
    onSelect: (value: WorkspaceSelection) => selected.push(value),
    onCommands: () => {},
  }

  await renderUi(
    async () => {
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      return <WorktreeSelector {...props} selection={seed} />
    },
    async ({ body, render, click }) => {
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')
      const box = body.querySelector('[role=checkbox]')

      assert.ok(box)
      await act(async () => box.click())
      assert.deepEqual(selected[0], { ...seed, alternative: '' })
      const selection = { ...seed, alternative: 'Try a different layout' }

      await render(<WorktreeSelector {...props} selection={selection} />)
      await act(async () => {
        repositories.resolve(['api', 'site'].map((name) => ({ name, branch: 'main' })))
        await repositories.promise
      })
      assert.equal(body.querySelector('textarea')?.value, selection.alternative)
      await click('Run before starting each copy')
      const options = [...body.querySelectorAll('[role=option]')]

      assert.deepEqual(
        options.map((el) => el.textContent?.trim()),
        ['None', 'Build'],
      )
      await act(async () => {
        options[1].dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
        )
        options[1].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      })
      assert.deepEqual(selected.at(-1), { ...selection, prepare: { id: 'build', updatedAt: 9 } })
    },
    async (channel) => {
      if (channel === 'project-workspaces:project')
        return { id: 'project', projectKey: 'key', path: '/source', baseBranch: 'main' }
      if (channel === 'project-workspaces:repositories') return repositories.promise
      if (channel === 'project-commands:list')
        return {
          commands: [
            { id: 'build', name: 'Build', updatedAt: 9 },
            { id: 'watch', name: 'Watch', keepRunning: true },
            { id: 'start', name: 'Start', autoStart: true },
          ],
        }

      return []
    },
  )
})

test('an installed Bot can be selected as a requirements source and its real status is shown', async () => {
  const selected: WorkspaceSelection[] = []

  await renderUi(
    async () => {
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      return (
        <WorktreeSelector
          teamId="package-source"
          folder="/source"
          onSelect={(value) => selected.push(value)}
          onCommands={() => {}}
        />
      )
    },
    async ({ body, click, render }) => {
      await click('Use an installed Bot as the requirements source')
      const choice = [...body.querySelectorAll('[role=option]')].find((option) =>
        option.textContent?.includes('Reviewer'),
      )

      assert.ok(choice)
      await act(async () => {
        choice.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
        )
        choice.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
        await Promise.resolve()
      })
      assert.equal(selected.at(-1)?.packageSource?.botId, 'bot')
      const { WorktreeSelector } = await import('./WorktreeSelector.tsx')

      await render(
        <WorktreeSelector
          teamId="package-source"
          folder="/source"
          selection={selected.at(-1)}
          onSelect={(value) => selected.push(value)}
          onCommands={() => {}}
        />,
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      assert.match(body.textContent ?? '', /Gmail.*Read mail.*Ready/)
      assert.match(body.textContent ?? '', /Slack.*Needs attention/)
      assert.doesNotMatch(body.textContent ?? '', /Connected\. Now allow/)
      assert.equal(selected.at(-1)?.packageSource?.revision, 3)
    },
    async (channel) =>
      channel === 'project-workspaces:project'
        ? { id: 'project', projectKey: 'key', path: '/source', baseBranch: 'main' }
        : channel === 'project-workspaces:list'
          ? []
          : true,
    {
      mexericaBotPackagesRequest: async (_method: string, path: string) =>
        path.endsWith('/installed')
          ? {
              ok: true,
              body: {
                bots: [{ botId: 'bot', packageId: 'reviewer', version: '1', name: 'Reviewer' }],
              },
            }
          : {
              ok: true,
              body: {
                packageId: 'reviewer',
                revision: 3,
                requirements: [
                  { provider: 'gmail', required: true, reason: 'Read mail', state: 'ready' },
                  { provider: 'slack', required: false, reason: 'Updates', state: 'missing' },
                ],
              },
            },
    },
  )
})
