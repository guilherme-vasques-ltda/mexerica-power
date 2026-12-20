import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWorkspaceState, selectBucket } from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'
import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'

import { terminalLinkNavigation } from './terminalLinks.ts'

function terminalStore() {
  const store = createWorkspaceStore(createWorkspaceState())

  store.actions.selectSession('chat-1', { teamId: 'team-1' })
  store.actions.openTabInSession('chat-1', {
    ...createWorkspaceTab('team-1'),
    id: 'term-1',
    active: 'team.terminal',
  })

  return store
}

test('opens the link as a browser tab after the terminal in the right session', () => {
  const store = terminalStore()
  const open = terminalLinkNavigation(store.getState(), {
    id: 'term-1',
    url: 'http://localhost:3000/login?next=/home',
  })

  assert.ok(open)
  assert.equal(open.sessionId, 'chat-1')
  assert.equal(open.afterTabId, 'term-1')
  assert.equal(open.tab.active, 'team.browser')
  assert.equal(open.tab.scope.teamId, 'team-1')
  assert.equal(open.tab.browserUrl, 'http://localhost:3000/login?next=/home')

  store.actions.openTabInSession(open.sessionId, open.tab, { afterTabId: open.afterTabId })
  const dock = selectBucket(store.getState(), 'chat-1')

  assert.deepEqual(
    dock.tabs.map((tab) => tab.id),
    ['term-1', open.tab.id],
  )
  assert.equal(dock.activeTabId, open.tab.id)
})

test('ignores a terminal that is gone and URLs that are not http(s)', () => {
  const store = terminalStore()

  assert.equal(
    terminalLinkNavigation(store.getState(), { id: 'missing', url: 'https://example.com' }),
    null,
  )
  // eslint-disable-next-line no-script-url -- refused by the URL check under test
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'not a url'])
    assert.equal(terminalLinkNavigation(store.getState(), { id: 'term-1', url }), null)
  assert.equal(
    terminalLinkNavigation(store.getState(), { id: 'term-1', url: 'https://example.com' })?.tab
      .browserUrl,
    'https://example.com/',
  )
})
