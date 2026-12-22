import assert from 'node:assert/strict'
import { test } from 'bun:test'

import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import {
  createWorkspaceState,
  currentSessionKey,
  selectBucket,
  selectMainPageTab,
} from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'

import { openInboxPage } from './openInboxPage.ts'

import type { WorkspaceTabState } from '../../app/workspaceTabState'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

function setup() {
  let seq = 0
  const createTab = (teamId: string): WorkspaceTabState => ({
    ...createWorkspaceTab(teamId),
    id: `tab-${String(++seq)}`,
  })
  const store = createWorkspaceStore(createWorkspaceState(), { createTab })

  store.actions.retainTeams([TEAM], TEAM)

  return store
}

test('from the initial workspace the Inbox opens on the main page', () => {
  const store = setup()

  assert.equal(store.getState().mainPageOpen, false)
  openInboxPage(store, TEAM)
  assert.equal(store.getState().mainPageOpen, true)
  assert.equal(selectMainPageTab(store.getState())?.active, 'team.inbox')
})

test('with a dock tab active the dock tab is left as it was', () => {
  const store = setup()

  store.actions.selectSession('chat-1')
  store.actions.openTab({ ...createWorkspaceTab(TEAM), id: 'dock-1' })
  const key = currentSessionKey(store.getState())
  const dock = () =>
    selectBucket(store.getState(), key).tabs.map((tab) => ({ id: tab.id, active: tab.active }))
  const before = dock()

  assert.deepEqual(
    before.map((tab) => tab.id),
    ['dock-1'],
  )
  openInboxPage(store, TEAM)
  assert.equal(selectMainPageTab(store.getState())?.active, 'team.inbox')
  assert.deepEqual(dock(), before)
})
