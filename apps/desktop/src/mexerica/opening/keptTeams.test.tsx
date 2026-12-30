import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AtlasTeam } from '../../types'

const OLD = '0123456789abcdef01234567'
const JOINED = '89abcdef0123456789abcdef'
const team = (id: string, name: string) => ({ id, name }) as AtlasTeam
const nothing = () => null
const dom = new Window()
const listing = Promise.withResolvers<AtlasTeam[]>()

Object.assign(dom, { api: { atlasListTeams: () => listing.promise } })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('../connectors/back-step', () => ({ takeBackStep: () => false }))

const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { createWorkspaceState, selectScope } =
  await import('../../app/workspace/store/workspaceState')
const { createWorkspaceStore } = await import('../../app/workspace/store/workspaceStore')
const { useWorkspaceTeams } = await import('../../app/workspace/useWorkspaceTeams')
const { keepTeams, keptTeams } = await import('./kept')

test('the teams kept show at once, and only the server drops the tabs of a team', async () => {
  setStorageAccount('nina@https://a.example')
  keepTeams([team(OLD, 'Pomar'), team(JOINED, 'Horta')])
  const store = createWorkspaceStore({
    ...createWorkspaceState(),
    teamScope: { kind: 'team', teamId: OLD },
  })
  const retained: string[][] = []
  const shown: string[][] = []
  const Shell = () => {
    useWorkspaceTeams({
      user: { id: 'nina' },
      setTeams: (next: AtlasTeam[]) => shown.push(next.map(({ name }) => name)),
      workspaceStore: store,
      workspaceActions: {
        ...store.actions,
        retainTeams: (ids: string[]) => retained.push(ids),
      },
      setError: nothing,
      setTeamsLoading: nothing,
      setBackendUnreachable: nothing,
      backendRetryTimerRef: { current: null },
      loadTeamsTokenRef: { current: 0 },
      setTeamsLoaded: nothing,
      updateActiveTab: nothing,
    } as never)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(async () => root.render(createElement(Shell)))
  assert.deepEqual(shown, [['Pomar', 'Horta']])
  assert.deepEqual(retained, [])

  await act(async () => listing.resolve([team(OLD, 'Pomar')]))
  assert.deepEqual(shown.at(-1), ['Pomar'])
  assert.deepEqual(retained, [[OLD]])
  assert.deepEqual(
    keptTeams().map(({ id }) => id),
    [OLD],
  )
  await act(async () => root.unmount())
})

test('a window with no team yet shows the first kept, and one left in a lost team waits', () => {
  const store = createWorkspaceStore(createWorkspaceState())

  store.actions.showKeptTeams([JOINED, OLD])
  assert.equal(selectScope(store.getState())?.teamId, JOINED)

  const lost = createWorkspaceStore({
    ...createWorkspaceState(),
    teamScope: { kind: 'team', teamId: 'lost' },
  })

  lost.actions.showKeptTeams([JOINED, OLD])
  assert.equal(lost.getState().teamsKnown, false)
})
