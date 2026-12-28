// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterAll, afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AtlasTeam } from '../../types'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { useWorkspaceTeamResources } = await import('../../app/workspace/useWorkspaceTeamResources')
const { useWorkspaceAccounts } = await import('../../app/workspace/useWorkspaceAccounts')
const { useWorkspaceRefresh } = await import('../../app/workspace/useWorkspaceRefresh')
const { useTabViewSetters } = await import('../../app/workspace/useTabViewSetters')
const { queryClient, STALE_MS } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { useTeamConnectors } = await import('./team-resources')

const ignore = () => {}
const calls: string[] = []
const team: AtlasTeam = { id: 'a', name: 'One', role: 'ADMINISTRATOR' }
const reads = (id: string) => [`${id}/connectors`, `${id}/gitlab`, `${id}/databases`]
let inventory: () => Promise<unknown>

Object.assign(dom, {
  api: {
    atlasListTeamConnectors: (id: string) => {
      calls.push(`${id}/connectors`)

      return inventory()
    },
    atlasListGitlabNamespaces: async (id: string) => {
      calls.push(`${id}/gitlab`)

      return []
    },
    atlasListDatabaseConnections: async (id: string) => {
      calls.push(`${id}/databases`)

      return []
    },
  },
})

function mount() {
  const root = createRoot(document.createElement('div'))
  let refresh: () => void
  let changed: () => void

  inventory = async () => ({})
  function Workspace({
    id,
    current,
    revision,
  }: {
    id: string
    current: AtlasTeam
    revision: number
  }) {
    const scope = { teamId: current.id, kind: 'team' }
    const tab = { id, scope, refreshKey: revision }
    const state = { sessionId: 'chat', buckets: { chat: { tabs: [tab], activeTabId: id } } }
    const args = {
      scope,
      activeTabId: id,
      refreshKey: revision,
      teams: [current],
      accountsByTeam: {},
      setAccountsByTeam: ignore,
      setGrafanaInstancesByTeam: ignore,
      setGithubInstallationsByTeam: ignore,
      setGitlabBindingsByTeam: ignore,
      setGitlabNamespacesByTeam: ignore,
      setDatabaseConnectionsByTeam: ignore,
      updateTab: ignore,
      updateActiveTab: ignore,
      invalidateNamespaces: ignore,
      sidebarActive: 'team.browser',
      breadcrumb: [],
      workspaceStore: { getState: () => state },
    }
    const resources = useWorkspaceTeamResources(args as never)

    useWorkspaceAccounts({ ...args, ...resources } as never)
    refresh = useWorkspaceRefresh(args as never).onRefresh
    changed = useTabViewSetters(id, ignore, current.id).onAccountsChanged
    // The Connectors page consumes the same inventory for sharing.
    useTeamConnectors(current.id)

    return null
  }

  return {
    render: (id: string, revision = 0, current = team) =>
      act(async () => root.render(<Workspace current={current} id={id} revision={revision} />)),
    refresh: () => act(async () => refresh()),
    changed: () => act(async () => changed()),
    close: () => act(async () => root.unmount()),
  }
}

afterEach(() => {
  queryClient.clear()
  calls.length = 0
  setStorageAccount(null)
})
afterAll(() => dom.happyDOM.close())

test('20 dock changes share three reads until stale, including the extra refreshKey bump', async () => {
  const ui = mount()

  try {
    await ui.render('A')
    for (let i = 0; i < 20; i++) {
      const tab = i % 2 ? 'A' : 'B'
      const revision = Math.floor(i / 2)

      await ui.render(tab, revision)
      await ui.render(tab, revision + 1)
    }
    assert.deepEqual(calls, reads('a'))
    queryClient.setQueryData(
      queryKeys.teamConnectors('a'),
      {},
      { updatedAt: Date.now() - STALE_MS - 1 },
    )
    await ui.render('B', 10)
    assert.deepEqual(calls, [...reads('a'), 'a/connectors'])
    calls.length = 0
    await ui.refresh()
    assert.deepEqual(calls, reads('a'))
    await act(async () => {
      dom.dispatchEvent(new dom.Event('nuphos:databases-changed'))
    })
    assert.deepEqual(calls, [...reads('a'), 'a/databases'])
  } finally {
    await ui.close()
  }
})

test('a write supersedes an unfinished inventory read for all panes', async () => {
  const ui = mount()
  const before = Promise.withResolvers<unknown>()

  try {
    inventory = () => before.promise
    await ui.render('A')
    await ui.render('B')
    assert.deepEqual(calls, reads('a'))
    inventory = async () => ({ github: [] })
    await ui.changed()
    assert.deepEqual(calls, [...reads('a'), ...reads('a')])
    await act(async () => before.resolve({ github: [{ installationId: 1 }] }))
    assert.deepEqual(queryClient.getQueryData(queryKeys.teamConnectors('a')), { github: [] })
  } finally {
    await ui.close()
  }
})

test('a different team, role, account or server cannot reuse the previous inventory', async () => {
  const ui = mount()

  try {
    setStorageAccount('user@one')
    await ui.render('A')
    await ui.render('A', 0, { ...team, role: 'VIEWER' })
    assert.deepEqual(calls, [...reads('a'), ...reads('a')])
    await ui.render('A', 0, { ...team, id: 'b' })
    assert.deepEqual(calls.slice(6), reads('b'))
    setStorageAccount('second@one')
    await ui.render('A')
    setStorageAccount('second@two')
    await ui.render('A')
    assert.deepEqual(calls.slice(9), [...reads('a'), ...reads('a')])
  } finally {
    await ui.close()
  }
})
