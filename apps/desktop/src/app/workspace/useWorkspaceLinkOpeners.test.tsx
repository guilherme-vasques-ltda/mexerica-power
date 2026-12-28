// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'

const TEAM = '0123456789abcdef01234567'
const USER = 'user-1'
const ORIGIN = '11111111-2222-4333-8444-555555555555'
const ELSEWHERE = '99999999-2222-4333-8444-555555555555'
const PLAIN = `/teams/${TEAM}/artifacts/report`
const STARRED = `${PLAIN}?chat=${ORIGIN}`

/** One pane's link opener with Settings open over it, as the Computers page sees it. */
async function paneUnderSettings(run: (pane: Awaited<ReturnType<typeof mountPane>>) => unknown) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const pane = await mountPane(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await run(pane)
  } finally {
    await pane.unmount()
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

async function mountPane(container: HTMLElement) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { listenOpenInApp } = await import('./openInApp')
  const { createWorkspaceState, selectActiveTab, selectAllResidentTabs } =
    await import('./store/workspaceState')
  const { createWorkspaceStore } = await import('./store/workspaceStore')
  // The openers as the workspace controller builds them.
  const { useStarredPanelLinkOpeners } = await import('../../mexerica/favorite-panel/open')
  const { WorkspacePaneContext } = await import('./WorkspacePaneContext')
  const store = createWorkspaceStore({ ...createWorkspaceState(), teamsKnown: true })
  const state = { settingsOpen: true, sections: [] as string[], conversations: [] as string[] }
  const openers = new Map<string, (href: string) => unknown>()
  const hook: { current?: ReturnType<typeof useStarredPanelLinkOpeners> } = {}
  const Pane = () => {
    hook.current = useStarredPanelLinkOpeners({
      accountsByTeam: {},
      workspaceStore: store,
      workspaceActions: store.actions,
      teams: [{ id: TEAM }],
      user: { id: USER },
      updateActiveTab: (update: (tab: never) => never) => {
        const id = selectActiveTab(store.getState())?.id

        store.actions.mapTabs((tab) => (tab.id === id ? update(tab as never) : tab))
      },
      openConversationInNewTab: (sessionId: string, teamId?: string) => {
        state.conversations.push(sessionId)
        store.actions.selectSession(sessionId, { teamId })
      },
      openSettingsSection: (section: string) => {
        state.sections.push(section)
      },
      setSettingsOpen: (open: boolean) => {
        state.settingsOpen = open
      },
    } as never)

    return null
  }
  const context = {
    paneId: 'a',
    registerLinkOpener: (id: string, open: (href: string) => unknown) => {
      openers.set(id, open)

      return () => openers.delete(id)
    },
  }
  const root = createRoot(container)
  const stop = listenOpenInApp(openers, 'a')

  await act(() =>
    root.render(
      createElement(
        WorkspacePaneContext.Provider,
        { value: context as never },
        createElement(Pane),
      ),
    ),
  )

  return {
    state,
    store,
    hook,
    tabs: (page: string) =>
      selectAllResidentTabs(store.getState()).filter((tab) => tab.active === page),
    unmount: async () => {
      stop()
      await act(() => root.unmount())
    },
  }
}

// #2947: Computers sits in Settings, which covers the workspace while it is open.
test('Open desktop on another computer, from Settings, shows the desktop it opens', async () => {
  const { openComputerScreen } = await import('../../views/settings/boxDesktop')

  await paneUnderSettings(({ state, tabs }) => {
    // What the Computers row's Open desktop does once the computer has handed over its screen.
    openComputerScreen('device-1', TEAM, 'runtime/r1', 0)

    assert.equal(tabs('team.desktop').length, 1)
    assert.equal(state.settingsOpen, false, 'Settings still covers the desktop it opened')
  })
})

test('a link to a page that lives in Settings keeps Settings open on that page', async () => {
  const { openInApp } = await import('./openInApp')

  await paneUnderSettings(({ state }) => {
    openInApp(`/teams/${TEAM}/agents`)

    assert.deepEqual(state.sections, ['workspace.computers'])
    assert.equal(state.settingsOpen, true)
  })
})

test('a Connectors link opens its page in view, as Archived opens its chat', async () => {
  const { openInApp } = await import('./openInApp')
  const { selectMainPageTab } = await import('./store/workspaceState')

  await paneUnderSettings(({ state, store }) => {
    openInApp(`/teams/${TEAM}/connectors`)

    assert.equal(store.getState().mainPageOpen, true)
    assert.equal(selectMainPageTab(store.getState())?.active, 'team.integrations')
    assert.equal(state.settingsOpen, false)
  })
})

test('opening a conversation from inside Settings opens it in view, as Archived does', async () => {
  const { openInApp } = await import('./openInApp')
  const sessionId = '11111111-2222-4333-8444-555555555555'

  await paneUnderSettings(({ state }) => {
    openInApp(`/teams/${TEAM}/agent/${sessionId}`)

    assert.deepEqual(state.conversations, [sessionId])
    assert.equal(state.settingsOpen, false)
  })
})

// #4505: reopening that chat from its own team would take the app back to the page's team.
test("a page of another team opens on a new chat in that team, not in the chat's dock", async () => {
  const { openInApp } = await import('./openInApp')
  const { selectBucket, selectScope, sessionKeyOf } = await import('./store/workspaceState')
  const other = '0123456789abcdef01234568'
  const sessionId = '11111111-2222-4333-8444-555555555555'

  await paneUnderSettings(({ store }) => {
    store.actions.selectSession(sessionId, { teamId: TEAM })
    openInApp(`/teams/${other}/dashboards`)

    const state = store.getState()

    assert.equal(state.sessionId, null)
    assert.equal(selectScope(state)?.teamId, other)
    assert.deepEqual(selectBucket(state, sessionKeyOf(sessionId)).tabs, [])
  })
})

// #4558: a mexerica://open link to a team, as a web page opens the app with.
test("a link to another team goes to that team on a new chat, not in the chat's dock", async () => {
  const { selectBucket, selectScope, sessionKeyOf } = await import('./store/workspaceState')
  const other = '0123456789abcdef01234568'
  const sessionId = '11111111-2222-4333-8444-555555555555'

  await paneUnderSettings(({ store, hook }) => {
    store.actions.selectSession(sessionId, { teamId: TEAM })
    hook.current?.openAppOpenDeepLink({ path: `/teams/${other}`, url: '' } as never)
    const state = store.getState()

    assert.equal(state.sessionId, null)
    assert.equal(selectScope(state)?.teamId, other)
    assert.deepEqual(selectBucket(state, sessionKeyOf(sessionId)).tabs, [])
  })
})

// #4558: only a bare team link stops at the team; a page of the team on screen still opens.
test('a link to a page of the team on screen opens that page beside the open chat', async () => {
  const { pageLocationForTab } = await import('../../app/workspaceTabFactory')
  const { selectBucket, selectScope, sessionKeyOf } = await import('./store/workspaceState')
  const sessionId = '11111111-2222-4333-8444-555555555555'

  await paneUnderSettings(({ store, hook }) => {
    store.actions.selectSession(sessionId, { teamId: TEAM })
    hook.current?.openAppOpenDeepLink({ path: `/teams/${TEAM}/dashboards`, url: '' } as never)
    const state = store.getState()
    const bucket = selectBucket(state, sessionKeyOf(sessionId))

    assert.equal(state.sessionId, sessionId)
    assert.equal(selectScope(state)?.teamId, TEAM)
    assert.deepEqual(
      bucket.tabs.map((tab) => [tab.id === bucket.activeTabId, pageLocationForTab(tab).pathname]),
      [[true, `/teams/${TEAM}/dashboards`]],
    )
  })
})

type Pane = Parameters<Parameters<typeof paneUnderSettings>[0]>[0]
type Entry = { label: string; href?: string; key?: string }

/** The pane with these favorites saved, on a server of its own, and the toasts it raises. */
async function paneWithFavorites(
  entries: Entry[],
  run: (
    pane: Pane & {
      favorites: () => Promise<Entry[]>
      errors: { title: unknown; action?: { label: string; onClick: () => void } }[]
    },
  ) => unknown,
) {
  const { api } = await import('../../api')
  const { toast } = await import('../../components/ui/toast')
  const { addSidebarFavorite, readSidebarFavorites, syncSidebarFavorites } =
    await import('../../lib/sidebarFavorites')
  const errors: { title: unknown; action?: { label: string; onClick: () => void } }[] = []
  const server = { entries: [] as Entry[], revision: 0 }
  const real = {
    get: api.atlasGetSidebarFavorites,
    put: api.atlasPutSidebarFavorites,
    error: toast.error,
  }

  api.atlasGetSidebarFavorites = async () => ({ ...server, updatedAt: null })
  api.atlasPutSidebarFavorites = async (_team, saved) => {
    server.entries = saved
    server.revision += 1

    return { ...server, updatedAt: null }
  }
  toast.error = ((title: unknown, _description, opts) => {
    errors.push({ title, action: opts?.action })

    return ''
  }) as typeof toast.error
  try {
    await paneUnderSettings(async (pane) => {
      for (const entry of entries) addSidebarFavorite(USER, TEAM, entry)
      await run({
        ...pane,
        errors,
        favorites: async () => {
          await syncSidebarFavorites(USER, TEAM)

          return readSidebarFavorites(USER, TEAM)
        },
      })
      await syncSidebarFavorites(USER, TEAM)
    })
  } finally {
    api.atlasGetSidebarFavorites = real.get
    api.atlasPutSidebarFavorites = real.put
    toast.error = real.error
  }
}

async function publishPanel(sessionId: string) {
  const { publishSessionArtifacts, releaseSessionArtifacts } =
    await import('../../lib/sessionArtifacts')
  const owner = Symbol('chat')

  publishSessionArtifacts(
    owner,
    sessionId,
    new Map([['report', [{ toolCallId: `call-${sessionId}`, content: '', version: 1 } as never]]]),
  )

  return () => releaseSessionArtifacts(owner, sessionId)
}

for (const newTab of [false, true]) {
  const click = newTab ? 'a new-tab click' : 'a plain click'

  test(`${click} on a starred panel opens its conversation and asks for the panel`, async () => {
    const { artifactPagePath, takeRequestedArtifact } = await import('../../lib/sessionArtifacts')
    const { selectBucket, sessionKeyOf } = await import('./store/workspaceState')

    await paneWithFavorites([{ label: 'Report', href: STARRED }], async ({ store, hook }) => {
      store.actions.selectSession(ELSEWHERE, { teamId: TEAM })
      hook.current?.onSidebarOpenPath(STARRED, 'Report', newTab)
      assert.equal(store.getState().sessionId, ORIGIN)

      // The conversation loads, then opens what the link asked for, as its chat view does.
      const release = await publishPanel(ORIGIN)

      assert.deepEqual(takeRequestedArtifact(ORIGIN), { artifactId: 'report', version: null })
      hook.current?.openNuphosLinkInNewTab(artifactPagePath(TEAM, 'report'))

      const open = (sessionId: string) =>
        selectBucket(store.getState(), sessionKeyOf(sessionId)).tabs

      assert.deepEqual(
        open(ORIGIN).map((tab) => [tab.active, tab.filter, tab.favoriteTitle ?? null]),
        [['team.artifact', 'report', null]],
      )
      assert.deepEqual(open(ELSEWHERE), [])
      release()
    })
  })
}

test('an older favorite takes the open chat that shows the panel, in place', async () => {
  const { takeRequestedArtifact } = await import('../../lib/sessionArtifacts')
  const entries = [
    { label: 'Report', href: PLAIN },
    { label: 'Dashboards', href: `/teams/${TEAM}/dashboards` },
  ]

  await paneWithFavorites(entries, async ({ store, hook, favorites, errors }) => {
    store.actions.selectSession(ORIGIN, { teamId: TEAM })
    const release = await publishPanel(ORIGIN)

    hook.current?.onSidebarOpenPath(PLAIN, 'Report', false)

    assert.deepEqual(await favorites(), [{ label: 'Report', href: STARRED }, entries[1]])
    assert.deepEqual(takeRequestedArtifact(ORIGIN), { artifactId: 'report', version: null })
    assert.deepEqual(errors, [])
    release()
  })
})

test('an older favorite next to the new one is dropped, not duplicated', async () => {
  const entries = [
    { label: 'Report', href: STARRED },
    { label: 'Report', href: PLAIN },
  ]

  await paneWithFavorites(entries, async ({ store, hook, favorites }) => {
    store.actions.selectSession(ORIGIN, { teamId: TEAM })
    const release = await publishPanel(ORIGIN)

    hook.current?.onSidebarOpenPath(PLAIN, 'Report', false)

    assert.deepEqual(await favorites(), [{ label: 'Report', href: STARRED }])
    release()
  })
})

test('an older favorite whose chat cannot be told says so and offers to remove it', async () => {
  const entries = [{ label: 'Report', href: PLAIN }]

  await paneWithFavorites(entries, async ({ store, hook, favorites, errors, state }) => {
    store.actions.selectSession(ELSEWHERE, { teamId: TEAM })
    hook.current?.onSidebarOpenPath(PLAIN, 'Report', false)

    assert.equal(store.getState().sessionId, ELSEWHERE)
    assert.deepEqual(state.conversations, [])
    assert.deepEqual(await favorites(), entries)
    assert.equal(errors.length, 1)
    assert.doesNotMatch(String(errors[0]?.title), /Report/)
    assert.equal(errors[0]?.action?.label, 'Remove from Favorites')
    errors[0]?.action?.onClick()
    assert.deepEqual(await favorites(), [])
  })
})

test('page and Drive favorites open as before', async () => {
  const { selectMainPageTab, selectActiveTab } = await import('./store/workspaceState')
  const dashboards = `/teams/${TEAM}/dashboards`

  await paneWithFavorites([], async ({ store, hook, errors }) => {
    store.actions.selectSession(ORIGIN, { teamId: TEAM })
    hook.current?.openNuphosLinkInNewTab(`/teams/${TEAM}/files`)
    hook.current?.onSidebarOpenPath(dashboards, 'Boards', false)

    assert.deepEqual(selectActiveTab(store.getState())?.favoriteTitle, {
      title: 'Boards',
      href: dashboards,
    })
    hook.current?.onSidebarOpenPath(`/teams/${TEAM}/drive`, 'Drive', false)

    assert.equal(store.getState().mainPageOpen, true)
    assert.equal(selectMainPageTab(store.getState())?.active, 'team.drive')
    assert.equal(store.getState().sessionId, ORIGIN)
    assert.deepEqual(errors, [])
  })
})
