// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isTurnChanges, openTurnChanges } from '../project-workspaces/commands-dock.ts'

import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore.ts'
import type { WorkspaceTabState } from '../../app/workspaceTabState.ts'

const worktreeId = '765985bd-f2fa-4a47-be79-21bedad5de01'

test('accepts only a turn-changes payload with a UUID worktree id', () => {
  assert.equal(isTurnChanges({ worktreeId }), true)
  assert.equal(isTurnChanges({ worktreeId: 'not-a-uuid' }), false)
  assert.equal(isTurnChanges({ worktreeId: 12 }), false)
  assert.equal(isTurnChanges(null), false)
  assert.equal(isTurnChanges('worktree'), false)
})

test('opens a turn-changes dock tab in the conversation or the current session', () => {
  const opened: { session?: string; tab: WorkspaceTabState; options?: unknown }[] = []
  const actions = {
    openTab: (tab: WorkspaceTabState, options?: unknown) => {
      opened.push({ tab, options })
    },
    openTabInSession: (session: string, tab: WorkspaceTabState, options?: unknown) => {
      opened.push({ session, tab, options })
    },
  } as unknown as WorkspaceActions

  openTurnChanges(actions, 'team', { worktreeId })
  openTurnChanges(actions, 'team', { worktreeId }, 'session-1')

  assert.equal(opened[0].tab.active, 'team.turn-changes')
  assert.deepEqual(opened[0].tab.turnChanges, { worktreeId })
  assert.equal(opened[0].tab.restoredTitle, 'What the Agent changed')
  assert.deepEqual(opened[0].options, { openDock: true })
  assert.equal(opened[1].session, 'session-1')
  assert.deepEqual(opened[1].tab.turnChanges, { worktreeId })
})
