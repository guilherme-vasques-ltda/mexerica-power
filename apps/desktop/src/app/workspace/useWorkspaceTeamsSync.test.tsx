// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useRef } from 'react'

import type { AtlasTeam } from '../../types'

const dom = new Window()
const nothing = () => {}
const team = (name: string) => ({ id: name.repeat(24), name }) as AtlasTeam
let answer = async () => [team('a'), team('b'), team('c')]

Object.assign(dom, {
  api: { atlasListTeams: () => answer(), atlasListMyInvitations: async () => [] },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { createWorkspaceState, selectScope } = await import('./store/workspaceState')
const { createWorkspaceStore } = await import('./store/workspaceStore')
const { useWorkspaceTeams } = await import('./useWorkspaceTeams')
const { useWorkspaceTeamsSync } = await import('./useWorkspaceTeamsSync')

async function open() {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const store = createWorkspaceStore({
    ...createWorkspaceState(),
    teamScope: { kind: 'team', teamId: team('a').id },
  })
  let teams = [team('a')]
  const setTeams = (items: AtlasTeam[]) => {
    teams = items
  }

  function Shell() {
    const args = {
      user: { id: 'nina' },
      teams,
      setTeams,
      teamsLoaded: true,
      workspaceStore: store,
      workspaceActions: store.actions,
      setError: nothing,
      setTeamsLoading: nothing,
      setBackendUnreachable: nothing,
      backendRetryTimerRef: useRef(null),
      loadTeamsTokenRef: useRef(0),
      setTeamsLoaded: nothing,
      updateActiveTab: nothing,
      setPendingInvitations: nothing,
      invitationsLoaded: true,
      setInvitationsLoaded: nothing,
    }
    const ws = useWorkspaceTeams(args as never)

    useWorkspaceTeamsSync({ ...args, ...ws } as never)

    return null
  }
  await act(async () => root.render(createElement(Shell)))

  return {
    current: () => selectScope(store.getState())?.teamId,
    names: () => teams.map(({ name }) => name),
    close: () => act(() => root.unmount()),
  }
}

test('both workspaces leave a lost team on focus and stay empty after a late response', async () => {
  const first = await open()
  const second = await open()
  const focus = () =>
    act(async () => {
      dom.dispatchEvent(new dom.Event('focus'))
    })

  try {
    answer = async () => [team('b'), team('c')]
    await focus()
    for (const view of [first, second]) {
      assert.deepEqual(view.names(), ['b', 'c'])
      assert.equal(view.current(), team('b').id)
    }

    const stale: ((items: AtlasTeam[]) => void)[] = []

    answer = () => new Promise((resolve) => stale.push(resolve))
    await focus()
    answer = async () => []
    await focus()
    assert.equal(stale.length, 2)
    await act(async () => {
      for (const resolve of stale) resolve([team('b')])
    })
    for (const view of [first, second]) {
      assert.deepEqual(view.names(), [])
      assert.equal(view.current(), undefined)
    }
  } finally {
    await first.close()
    await second.close()
  }
})
