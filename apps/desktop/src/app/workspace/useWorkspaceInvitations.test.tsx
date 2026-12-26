// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AtlasTeam, TeamInvitation } from '../../types'

const dom = new Window()

Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })
Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const writes: string[] = []
const notices: string[] = []
let refresh: (() => void) | undefined
let unavailable = ''
let existing = false
const joined = { id: 't1', name: 'Pomar', role: 'EDITOR' }
const invite = { id: 'i1', teamId: 't1', role: 'ADMINISTRATOR', team: joined } as TeamInvitation

mock.module('../../api', () => ({
  api: {
    atlasAcceptInvitation: async () => {
      writes.push('accept')

      return { teamId: 't1', role: 'EDITOR', alreadyMember: existing }
    },
    atlasRejectInvitation: async () => {
      writes.push('reject')
    },
    atlasJoinDiscoverableTeam: async () => {
      writes.push('domain')

      return joined
    },
    atlasListMyInvitations: async () => {
      if (unavailable === 'invitations') throw new Error('offline')

      return []
    },
    atlasListTeams: async () => {
      if (unavailable === 'teams') throw new Error('offline')

      return [joined]
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: string, description: string) => notices.push(title, description),
    apiError: (_title: string, _error: unknown, opts: { action: { onClick: () => void } }) => {
      refresh = opts.action.onClick
    },
  },
}))
const { useWorkspaceInvitations } = await import('./useWorkspaceInvitations')

async function mount(invited = true) {
  writes.length = 0
  notices.length = 0
  refresh = undefined
  existing = false
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  let pending = invited ? [invite] : []
  let teams: AtlasTeam[] = []
  let ops!: ReturnType<typeof useWorkspaceInvitations>

  function View() {
    ops = useWorkspaceInvitations({
      pendingInvitations: pending,
      invitationsFetchTokenRef: { current: 0 },
      loadTeamsTokenRef: { current: 0 },
      setTeamsLoading: () => {},
      workspaceStore: { getState: () => ({ teamsKnown: false }) },
      setPendingInvitations: (change: (old: TeamInvitation[]) => TeamInvitation[]) => {
        pending = change(pending)
      },
      applyPendingInvitations: (items: TeamInvitation[]) => {
        pending = items
      },
      setLandingCelebration: () => {},
      bootstrapTeams: (items: AtlasTeam[]) => {
        teams = items
      },
    } as never)

    return null
  }
  await act(async () => root.render(createElement(View)))

  return { ops, teams: () => teams, pending: () => pending, close: () => act(() => root.unmount()) }
}

test('confirmed membership survives either failed read, with a read-only retry', async () => {
  for (const failed of ['teams', 'invitations']) {
    const ui = await mount()

    try {
      unavailable = failed
      assert.equal(await ui.ops.acceptInvitation('i1'), 't1')
      assert.deepEqual(ui.teams(), [joined])
      assert.deepEqual(ui.pending(), [])
      assert.match(notices.join(' '), /Administrator.*Editor/)
      assert.ok(refresh)
      unavailable = ''
      await act(async () => refresh?.())
      assert.deepEqual(writes, ['accept'])
    } finally {
      await ui.close()
    }
  }
})

test('domain and rejection keep the successful write if the next read fails', async () => {
  for (const reject of [true, false]) {
    const ui = await mount(reject)

    try {
      unavailable = reject ? 'invitations' : 'teams'
      if (reject) await ui.ops.rejectInvitation('i1')
      else await ui.ops.joinDiscoverableTeam('t1')
      assert.deepEqual(ui.pending(), [])
      assert.ok(refresh)
      unavailable = ''
      await act(async () => refresh?.())
      assert.deepEqual(writes, [reject ? 'reject' : 'domain'])
    } finally {
      await ui.close()
    }
  }
})

test('a domain match accepts the invitation, reporting an existing membership', async () => {
  const ui = await mount()

  try {
    unavailable = ''
    existing = true
    await ui.ops.joinDiscoverableTeam('t1')
    assert.deepEqual(writes, ['accept'])
    assert.match(notices.join(' '), /already belong/)
    assert.deepEqual(ui.pending(), [])
  } finally {
    await ui.close()
  }
})
