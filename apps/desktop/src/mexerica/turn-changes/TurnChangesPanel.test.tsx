// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record } from '../project-workspaces/ui-test-fixtures.tsx'

import { setTurnChangesEnabled } from './preference.ts'
import { TurnChangesPanel } from './TurnChangesPanel.tsx'
import { renderUi } from './ui-test-fixtures.tsx'

import type { ChangedFileView, TaskChanges } from '../project-workspaces/contract.ts'

const worktreeId = record.id
const patch = '@@ -1,2 +1,2 @@\n const a = 1\n-const b = 2\n+const b = 3'
const file: ChangedFileView = {
  path: 'src/app.ts',
  status: 'modified',
  additions: 1,
  deletions: 1,
  patch,
}

function ready(files: ChangedFileView[], extra?: Partial<TaskChanges>): TaskChanges {
  return {
    state: 'ready',
    base: 'abc',
    files,
    omittedFiles: 0,
    truncated: false,
    ...extra,
  } as TaskChanges
}

test('loads the changes, lists files and refreshes on demand', async () => {
  const requests: unknown[] = []
  const changes = ready([
    file,
    {
      path: 'src/added.ts',
      status: 'added',
      additions: 2,
      deletions: 0,
      patch: '@@ -0,0 +1,2 @@\n+one\n+two',
    },
  ])

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body, click }) => {
      assert.match(body.textContent ?? '', /2 files · \+3 −1/)
      assert.match(body.textContent ?? '', /src\/app\.ts/)
      assert.match(body.textContent ?? '', /const b = 3/)
      assert.ok(
        [...body.querySelectorAll('[id]')].some(
          (element) => element.id === 'changed-file:src/app.ts',
        ),
      )
      assert.ok(body.querySelector('[data-line-new="2"][data-side="unified"]'))
      await click('Refresh')
      assert.equal(requests.length, 2)
    },
    (_channel, _team, input) => {
      requests.push(input)

      return Promise.resolve(changes)
    },
  )
})

test('shows plain messages for busy, missing and failed loads', async () => {
  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /Finish the ongoing merge or rebase/)
      assert.doesNotMatch(body.textContent ?? '', /Error invoking|change failed/)
    },
    () => Promise.resolve({ state: 'unavailable', reason: 'busy' }),
  )

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /no longer available/)
    },
    () => Promise.resolve({ state: 'unavailable', reason: 'missing' }),
  )

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /Could not load the changes\. Try again\./)
      assert.doesNotMatch(body.textContent ?? '', /raw failure/)
    },
    () => Promise.reject(new Error('raw failure')),
  )
})

test('switches between stacked and side-by-side rows', async () => {
  const changes = ready([file])

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body, click }) => {
      assert.equal(body.querySelectorAll('[data-side="unified"]').length > 0, true)
      assert.equal(body.querySelectorAll('[data-side="left"]').length, 0)
      await click('Side by side')
      assert.equal(body.querySelectorAll('[data-side="left"]').length > 0, true)
      assert.equal(body.querySelectorAll('[data-side="right"]').length > 0, true)
      assert.equal(localStorage.getItem('mexerica.turnChanges.layout'), 'side-by-side')
      await click('Stacked')
      assert.equal(body.querySelectorAll('[data-side="unified"]').length > 0, true)
    },
    () => Promise.resolve(changes),
  )
})

test('re-requests when ignoring whitespace and switches to color-blind colors', async () => {
  const requests: { ignoreWhitespace?: boolean }[] = []
  const changes = ready([file])

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body, click }) => {
      const added = [...body.querySelectorAll('[data-line-new]')].find(
        (row) => row.getAttribute('data-line-new') === '2',
      )

      assert.match(added?.className ?? '', /text-success/)
      await click('Color-blind friendly colors')
      const colorBlindAdded = [...body.querySelectorAll('[data-line-new]')].find(
        (row) => row.getAttribute('data-line-new') === '2',
      )
      const removed = [...body.querySelectorAll('[data-line-old]')].find(
        (row) => row.getAttribute('data-line-old') === '2',
      )

      assert.match(colorBlindAdded?.className ?? '', /text-diff-added/)
      assert.match(removed?.className ?? '', /text-diff-removed/)
      await click('Ignore whitespace')
      assert.equal(requests.at(-1)?.ignoreWhitespace, true)
    },
    (_channel, _team, input) => {
      requests.push(input as { ignoreWhitespace?: boolean })

      return Promise.resolve(changes)
    },
  )
})

test('shows empty state, omitted file messages and the truncation notice', async () => {
  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /No changes yet/)
    },
    () => Promise.resolve(ready([])),
  )

  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      const text = body.textContent ?? ''

      assert.match(text, /Some files are too large to show here\./)
      assert.match(text, /Binary file, not shown\./)
      assert.match(text, /File too large to show\./)
      assert.match(text, /Generated file, hidden\./)
      assert.match(text, /Link or special file, not shown\./)
      assert.match(text, /4 files · \+0 −0/)
    },
    () =>
      Promise.resolve(
        ready(
          [
            { path: 'bin', status: 'added', additions: 0, deletions: 0, omitted: 'binary' },
            { path: 'big', status: 'added', additions: 0, deletions: 0, omitted: 'tooLarge' },
            { path: 'lock', status: 'modified', additions: 0, deletions: 0, omitted: 'generated' },
            { path: 'link', status: 'added', additions: 0, deletions: 0, omitted: 'special' },
          ],
          { omittedFiles: 1, truncated: true },
        ),
      ),
  )
})

test('preference off turns the panel off', async () => {
  await renderUi(
    <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /This panel is turned off in Settings\./)
    },
    () => Promise.resolve(ready([file])),
    () => setTurnChangesEnabled(false),
  )
})
