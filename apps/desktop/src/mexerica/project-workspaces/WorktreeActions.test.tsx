// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, renderUi, status } from './ui-test-fixtures.tsx'

import type { WorktreeAction } from './contract.ts'

const clean = {
  ...status,
  dirty: false,
  staged: 0,
  modified: 0,
  untracked: 0,
  ignored: 0,
  ahead: 0,
  behind: 0,
}

test('shows conflict paths and blocks merge and removal while an update is incomplete', async () => {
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
      assert.match(body.textContent, /Some files changed in both places/)
      assert.doesNotMatch(body.textContent, /Discard isolated copy|Add to main project/)
      const next = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Continue update',
      )!

      assert.equal(next.disabled, true)
      await click('Cancel update')
      assert.deepEqual(requested, ['abort'])
    },
  )
})

test('makes cleanup available for missing copies and finished copies with ignored files', async () => {
  const requested: WorktreeAction[] = []
  const { WorktreeActions } = await import('./WorktreeActions.tsx')
  const props = {
    onClose: () => {},
    onNew: () => {},
    onTerminal: () => Promise.resolve(),
    onRefresh: () => Promise.resolve(),
    onAction: (action: WorktreeAction) => {
      requested.push(action)

      return Promise.resolve(true)
    },
  }

  await renderUi(
    <WorktreeActions
      {...props}
      record={{ ...record, state: 'missing' }}
      status={{ ...status, missing: true }}
    />,
    async ({ body, click, render }) => {
      const merge = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Add to main project',
      )!

      assert.equal(merge.disabled, true)
      assert.match(body.textContent, /The isolated copy folder is missing/)
      await click('Discard isolated copy')
      await render(
        <WorktreeActions
          {...props}
          record={record}
          status={{ ...status, dirty: false, ahead: 0 }}
        />,
      )
      await click('Finish isolated copy')
      assert.deepEqual(requested, ['discard', 'complete'])
    },
  )
})

test('a clean copy says everything is up to date', async () => {
  const { WorktreeActions } = await import('./WorktreeActions.tsx')

  await renderUi(
    <WorktreeActions
      record={record}
      status={clean}
      onClose={() => {}}
      onNew={() => {}}
      onTerminal={() => Promise.resolve()}
      onRefresh={() => Promise.resolve()}
      onAction={() => Promise.resolve(true)}
    />,
    async ({ body }) => {
      assert.match(body.textContent, /Everything is up to date/)
    },
  )
})

test('pending changes block adding to the main project and explain why', async () => {
  const { WorktreeActions } = await import('./WorktreeActions.tsx')

  await renderUi(
    <WorktreeActions
      record={record}
      status={{ ...clean, dirty: true, staged: 1 }}
      onClose={() => {}}
      onNew={() => {}}
      onTerminal={() => Promise.resolve()}
      onRefresh={() => Promise.resolve()}
      onAction={() => Promise.resolve(true)}
    />,
    async ({ body }) => {
      const merge = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Add to main project',
      )!

      assert.equal(merge.disabled, true)
      assert.match(
        body.querySelector('[role="status"]')?.textContent ?? '',
        /Save or discard the pending changes before adding to the main project\./,
      )
    },
  )
})

test('updates waiting from the main project block adding to it and explain why', async () => {
  const { WorktreeActions } = await import('./WorktreeActions.tsx')

  await renderUi(
    <WorktreeActions
      record={record}
      status={{ ...clean, behind: 2 }}
      onClose={() => {}}
      onNew={() => {}}
      onTerminal={() => Promise.resolve()}
      onRefresh={() => Promise.resolve()}
      onAction={() => Promise.resolve(true)}
    />,
    async ({ body }) => {
      const merge = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Add to main project',
      )!

      assert.equal(merge.disabled, true)
      assert.match(body.textContent, /Update from the main project first\./)
    },
  )
})

test('asks the Bot to fix conflicts with the copy folder and files, without touching actions', async () => {
  const prompts: string[] = []
  const requested: WorktreeAction[] = []
  let closed = false
  const { WorktreeActions } = await import('./WorktreeActions.tsx')

  await renderUi(
    <WorktreeActions
      record={record}
      status={{
        ...status,
        operation: 'rebase',
        conflicts: ['apps/site/readme.txt', 'apps/site/page.tsx'],
      }}
      onClose={() => {
        closed = true
      }}
      onNew={() => {}}
      onTerminal={() => Promise.resolve()}
      onRefresh={() => Promise.resolve()}
      onAction={(action) => {
        requested.push(action)

        return Promise.resolve(true)
      }}
      onAskBot={(prompt) => prompts.push(prompt)}
    />,
    async ({ body, click }) => {
      assert.match(body.textContent, /apps\/site\/readme\.txt/)
      assert.match(body.textContent, /apps\/site\/page\.tsx/)
      await click('Ask the Agent to fix')
      assert.equal(prompts.length, 1)
      assert.match(prompts[0], /\/worktrees\/task/)
      assert.match(prompts[0], /apps\/site\/readme\.txt/)
      assert.match(prompts[0], /apps\/site\/page\.tsx/)
      assert.match(prompts[0], /git add/)
      assert.deepEqual(requested, [])
      assert.equal(closed, true)
    },
  )
})

test('hides the Bot fix button when the preference is off or no handler is given', async () => {
  const { setBotFixEnabled } = await import('./bot-fix-preference.ts')
  const { WorktreeActions } = await import('./WorktreeActions.tsx')
  const conflicted = {
    ...status,
    operation: 'rebase' as const,
    conflicts: ['apps/site/readme.txt'],
  }
  const baseProps = {
    record,
    status: conflicted,
    onClose: () => {},
    onNew: () => {},
    onTerminal: () => Promise.resolve(),
    onRefresh: () => Promise.resolve(),
    onAction: () => Promise.resolve(true),
  }

  try {
    setBotFixEnabled(true)
    await renderUi(<WorktreeActions {...baseProps} />, async ({ body }) => {
      assert.doesNotMatch(body.textContent, /Ask the Agent to fix/)
    })
    await renderUi(
      async () => {
        setBotFixEnabled(false)

        return <WorktreeActions {...baseProps} onAskBot={() => {}} />
      },
      async ({ body }) => {
        assert.doesNotMatch(body.textContent, /Ask the Agent to fix/)
      },
    )
  } finally {
    setBotFixEnabled(true)
  }
})
