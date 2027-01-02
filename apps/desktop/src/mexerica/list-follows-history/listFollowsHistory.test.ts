import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWorkspaceState } from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'
import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import { setSidebarMode, sidebarMode } from '../../components/sidebar/sidebarModeStore.ts'

import { listFollowsHistory } from './listFollowsHistory.ts'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

for (const list of [0, 1] as const)
  test(`Back from the Inbox to the start screen brings list ${String(list)} back`, () => {
    const store = createWorkspaceStore(createWorkspaceState(), { createTab: createWorkspaceTab })
    const step = (direction: -1 | 1) => {
      store.actions.stepSurface(direction)
      listFollowsHistory(store.getState())
    }

    store.actions.retainTeams([TEAM], TEAM)
    store.actions.selectSession(null)
    setSidebarMode(TEAM, list)
    store.actions.openMainPage(TEAM, (tab) => ({ ...tab, active: 'team.inbox' }))
    setSidebarMode(TEAM, 2)

    step(-1)
    assert.equal(store.getState().mainPageOpen, false)
    assert.equal(sidebarMode(TEAM, 0), list)
    step(1)
    assert.equal(sidebarMode(TEAM, 0), 2)
  })

test('a conversation opened from the Inbox keeps the Inbox beside it', () => {
  const store = createWorkspaceStore(createWorkspaceState(), { createTab: createWorkspaceTab })

  store.actions.retainTeams([TEAM], TEAM)
  store.actions.selectSession('chat')
  setSidebarMode(TEAM, 2)
  listFollowsHistory(store.getState())
  assert.equal(sidebarMode(TEAM, 0), 2)
})
