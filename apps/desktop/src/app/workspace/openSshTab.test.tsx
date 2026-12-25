import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'

import type { WorkspaceTabState } from '../workspaceTabState'

// Run with: cd apps/desktop && bun test src/app/workspace/openSshTab.test.tsx

const closed: string[] = []

mock.module('../../api', () => ({
  api: { sshTerminalClose: async (id: string) => void closed.push(id) },
}))

const { openSshTab } = await import('./openSshTab')

const page = { scope: { kind: 'aws-account', teamId: 't', accountId: 'a' }, active: 'aws.ec2' }
const host = { instanceName: 'i-1', region: 'us-east-1', publicIp: '192.0.2.1', username: null }

/** Opens a tab whose session settles as `start` does; `shut` closes the tab first. */
async function open(start: () => Promise<{ id: string }>, shut = false) {
  let tab = null as unknown as WorkspaceTabState
  const closedSshTabsRef = { current: new Set<string>() }

  openSshTab(
    {
      closedSshTabsRef,
      setError: () => undefined,
      openTab: (next) => {
        tab = next
      },
      updateTab: (id, update) => {
        assert.equal(id, tab.id)
        tab = update(tab)
      },
    },
    page as Parameters<typeof openSshTab>[1],
    host,
    start,
  )
  assert.equal(tab.sshTerminal?.status, 'connecting')
  if (shut) closedSshTabsRef.current.add(tab.id)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(closedSshTabsRef.current.size, 0)

  return tab
}

beforeEach(() => {
  closed.length = 0
})

test('the tab shows the page, then the session that connected', async () => {
  const tab = await open(async () => ({ id: 's1' }))

  assert.deepEqual([tab.active, tab.scope], [page.active, page.scope])
  assert.deepEqual(tab.sshTerminal, { ...host, sessionId: 's1', status: 'connected', error: null })
})

test('a refused session says why', async () => {
  const tab = await open(() => Promise.reject(new Error('no route')))

  assert.deepEqual([tab.sshTerminal?.status, tab.sshTerminal?.error], ['error', 'no route'])
})

test('a session that arrives after its tab closed is closed too', async () => {
  const tab = await open(async () => ({ id: 's2' }), true)

  assert.equal(tab.sshTerminal?.status, 'connecting')
  assert.deepEqual(closed, ['s2'])
})
