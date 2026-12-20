import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi, status } from './ui-test-fixtures.tsx'

const setId = '0b9c2d4e-1f3a-4b5c-8d6e-7f8a9b0c1d2e'
const api = { ...record, id: 'm1', sourceRoot: '/projects/api', setId }
const site = { ...record, id: 'm2', sourceRoot: '/projects/site', setId }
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
