import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi, status } from './ui-test-fixtures.tsx'

const setId = '0b9c2d4e-1f3a-4b5c-8d6e-7f8a9b0c1d2e'
const member = (id: string, folder: string) => {
  const worktreeRoot = `/copies/sets/${setId}/${folder}`

  return {
    ...record,
    id,
    sourceRoot: `/projects/${folder}`,
    worktreeRoot,
    workspacePath: worktreeRoot,
    setId,
  }
}
const api = member('m1', 'api')
const site = member('m2', 'site')
const clean = { ...status, dirty: false, staged: 0, modified: 0, untracked: 0, ahead: 0, behind: 0 }

test('shows one pill per folder and finishes or discards the whole copy', async () => {
  const calls: [string, unknown][] = []
  let managing = false

  await renderUi(
    async () => {
      const { ConversationSet } = await import('./ConversationSet.tsx')

      return (
        <ConversationSet
          setId={setId}
          members={[api, site]}
          teamId="team"
          visible
          managing={false}
          onManage={(open) => {
            managing = open
          }}
        />
      )
    },
    async ({ body, click, render }) => {
      await act(async () => {
        await Promise.resolve()
      })
      assert.match(body.textContent, /api/)
      assert.match(body.textContent, /site/)
      assert.match(body.textContent, /4 files changed/)
      assert.match(body.textContent, /Everything is up to date/)
      await click('Manage isolated copy of site')
      assert.equal(managing, true)
      const { ConversationSet } = await import('./ConversationSet.tsx')

      await render(
        <ConversationSet
          setId={setId}
          members={[api, site]}
          teamId="team"
          visible
          managing
          onManage={() => {}}
        />,
      )
      assert.match(body.textContent, /Finishing or discarding applies to every folder/)
      assert.match(body.textContent, /Save or discard the pending changes/)
      const finish = [...body.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Finish isolated copy',
      )

      assert.equal(finish?.disabled, true)
      await click('Discard isolated copy')
      assert.deepEqual(
        calls.filter(([channel]) => channel === 'project-workspaces:set-action'),
        [['project-workspaces:set-action', { id: setId, action: 'discard' }]],
      )
    },
    (channel, _team, input) => {
      calls.push([channel, input])
      if (channel === 'project-workspaces:set-status')
        return Promise.resolve({
          set: { id: setId, members: [api, site] },
          members: [
            { id: 'm1', status: { ...clean, id: 'm1' }, closed: false },
            { id: 'm2', status: { ...status, id: 'm2' }, closed: false },
          ],
        })
      if (channel === 'project-workspaces:list') return Promise.resolve([])

      return Promise.resolve(true)
    },
  )
})

test('turns a set error into a plain sentence', async () => {
  await renderUi(
    async () => {
      const { SetActions } = await import('./SetActions.tsx')

      return (
        <SetActions
          members={[api]}
          status={{
            set: { id: setId } as never,
            members: [{ id: 'm1', status: { ...clean, id: 'm1' }, closed: false }],
          }}
          onClose={() => {}}
          onAction={() => Promise.reject(new Error('Workspace set member p1 has local changes'))}
          onRefresh={() => Promise.resolve()}
        />
      )
    },
    async ({ body, click }) => {
      await click('Finish isolated copy')
      assert.match(
        body.querySelector('[role=alert]')?.textContent ?? '',
        /Save or discard the pending changes, then try again/,
      )
      assert.doesNotMatch(body.textContent, /Workspace set member/)
    },
  )
})

test('reports partial removal by name while refreshing the conversation and the worktree list', async () => {
  const closed = { ...api, state: 'closed' as const }
  const calls: string[] = []
  let removed = false

  await renderUi(
    async () => {
      const { ToastProvider } = await import('../../components/ui/ToastProvider.tsx')
      const { ConversationSet } = await import('./ConversationSet.tsx')

      return (
        <ToastProvider>
          <ConversationSet
            setId={setId}
            members={[api, site]}
            teamId="partial-team"
            visible
            managing
            onManage={() => {}}
          />
        </ToastProvider>
      )
    },
    async ({ body, click }) => {
      assert.ok(body.querySelector('button[aria-label="Manage isolated copy of api"]'))
      calls.length = 0
      await click('Discard isolated copy')
      assert.deepEqual(calls, [
        'project-workspaces:set-action',
        'project-workspaces:set-status',
        'project-workspaces:list',
      ])
      assert.equal(body.querySelector('button[aria-label="Manage isolated copy of api"]'), null)
      assert.equal(body.querySelector('[role=group][aria-label="api"]'), null)
      assert.ok(body.querySelector('[role=group][aria-label="site"]'))
      assert.match(body.querySelector('[role=dialog]')?.textContent ?? '', /api.*Folder removed/)
      assert.match(body.textContent, /The isolated copy was only partly removed\./)
      assert.match(body.textContent, /Removed api\. Removal stopped at site\./)
      assert.doesNotMatch(body.textContent, /m1|m2|\/projects\//)

      await click('Refresh')
      assert.match(body.textContent, /Removed api\. Removal stopped at site\./)
      await click('Dismiss')
      assert.doesNotMatch(body.textContent, /The isolated copy was only partly removed/)
      assert.match(body.querySelector('[role=dialog]')?.textContent ?? '', /api.*Folder removed/)
      assert.equal(calls.filter((channel) => channel === 'project-workspaces:set-action').length, 1)
    },
    (channel) => {
      calls.push(channel)
      if (channel === 'project-workspaces:set-action') {
        removed = true

        return Promise.resolve({ removedFolders: ['api'], stoppedAt: 'site' })
      }
      if (channel === 'project-workspaces:set-status')
        return Promise.resolve({
          set: { id: setId, members: [removed ? closed : api, site] },
          members: [
            {
              id: 'm1',
              status: { ...clean, id: 'm1', branch: removed ? null : api.branch },
              closed: removed,
            },
            { id: 'm2', status: { ...clean, id: 'm2' }, closed: false },
          ],
        })

      return Promise.resolve(removed ? [closed, site] : [api, site])
    },
  )
})

test('refreshes both reads after a rejected action and keeps cancellation silent', async () => {
  const calls: string[] = []
  let cancelled = true

  await renderUi(
    async () => {
      const { ConversationSet } = await import('./ConversationSet.tsx')

      return (
        <ConversationSet
          setId={setId}
          members={[api, site]}
          teamId="cancelled-team"
          visible
          managing
          onManage={() => {}}
        />
      )
    },
    async ({ body, click }) => {
      await click('Discard isolated copy')
      assert.equal(body.querySelector('[role=alert]'), null)
      assert.ok(body.querySelector('[role=group][aria-label="api"]'))
      assert.ok(body.querySelector('[role=group][aria-label="site"]'))

      calls.length = 0
      cancelled = false
      await click('Discard isolated copy')
      assert.deepEqual(calls, [
        'project-workspaces:set-action',
        'project-workspaces:set-status',
        'project-workspaces:list',
      ])
      assert.match(
        body.querySelector('[role=alert]')?.textContent ?? '',
        /The isolated copy changed while you confirmed/,
      )
    },
    (channel) => {
      calls.push(channel)
      if (channel === 'project-workspaces:set-action')
        return cancelled
          ? Promise.resolve(false)
          : Promise.reject(new Error('Worktree changed during confirmation at project p1'))
      if (channel === 'project-workspaces:set-status')
        return Promise.resolve({
          set: { id: setId, members: [api, site] },
          members: [
            { id: 'm1', status: { ...clean, id: 'm1' }, closed: false },
            { id: 'm2', status: { ...clean, id: 'm2' }, closed: false },
          ],
        })

      return Promise.resolve([api, site])
    },
  )
})

test('adds one folder to the main project, then finishing the whole copy opens up', async () => {
  const calls: [string, unknown][] = []
  let merged = false
  const buttonIn = (body: Window['document']['body'], group: string, label: string) =>
    [...body.querySelectorAll(`[role=group][aria-label="${group}"] button`)].find(
      (button) => button.textContent?.trim() === label,
    ) as HTMLButtonElement | undefined
  const finishButton = (body: Window['document']['body']) =>
    [...body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Finish isolated copy',
    )

  await renderUi(
    async () => {
      const { ConversationSet } = await import('./ConversationSet.tsx')

      return (
        <ConversationSet
          setId={setId}
          members={[api, site]}
          teamId="team"
          visible
          managing
          onManage={() => {}}
        />
      )
    },
    async ({ body }) => {
      await act(async () => {
        await Promise.resolve()
      })
      assert.match(body.textContent, /Add the changes to the main project before finishing/)
      assert.equal(finishButton(body)?.disabled, true)
      assert.ok(buttonIn(body, 'api', 'Update from main project'))
      const add = buttonIn(body, 'site', 'Add to main project')

      assert.equal(add?.disabled, false)
      await act(async () => {
        add?.click()
        await Promise.resolve()
      })
      await act(async () => {
        await Promise.resolve()
      })
      assert.deepEqual(
        calls.filter(([channel]) => channel === 'project-workspaces:action'),
        [['project-workspaces:action', { id: 'm2', action: 'merge' }]],
      )
      assert.equal(finishButton(body)?.disabled, false)
    },
    (channel, _team, input) => {
      calls.push([channel, input])
      if (channel === 'project-workspaces:action') merged = true
      if (channel === 'project-workspaces:set-status')
        return Promise.resolve({
          set: { id: setId, members: [api, site] },
          members: [
            { id: 'm1', status: { ...clean, id: 'm1' }, closed: false },
            { id: 'm2', status: { ...clean, id: 'm2', ahead: merged ? 0 : 1 }, closed: false },
          ],
        })
      if (channel === 'project-workspaces:list') return Promise.resolve([])

      return Promise.resolve(true)
    },
  )
})

test('a folder already closed does not keep the rest of the copy from finishing', async () => {
  const closed = { ...api, state: 'closed' as const }

  await renderUi(
    async () => {
      const { ConversationSet } = await import('./ConversationSet.tsx')

      return (
        <ConversationSet
          setId={setId}
          members={[closed, site]}
          teamId="team"
          visible
          managing
          onManage={() => {}}
        />
      )
    },
    async ({ body }) => {
      await act(async () => {
        await Promise.resolve()
      })
      const finish = [...body.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Finish isolated copy',
      )

      assert.equal(finish?.disabled, false)
    },
    (channel) => {
      if (channel === 'project-workspaces:set-status')
        return Promise.resolve({
          set: { id: setId, members: [closed, site] },
          members: [
            { id: 'm1', status: { ...clean, id: 'm1', branch: null }, closed: true },
            { id: 'm2', status: { ...clean, id: 'm2' }, closed: false },
          ],
        })
      if (channel === 'project-workspaces:list') return Promise.resolve([])

      return Promise.resolve(true)
    },
  )
})
