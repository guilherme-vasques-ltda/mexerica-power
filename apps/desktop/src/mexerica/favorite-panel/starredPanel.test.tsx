import assert from 'node:assert/strict'

import { setDefaultTimeout, test } from 'bun:test'
import { createElement } from 'react'

import type { WorkspaceTabState } from '../../app/workspaceTabState'

setDefaultTimeout(30_000)

const TEAM = '0123456789abcdef01234567'
const USER = 'user-1'
const CHAT = '11111111-2222-4333-8444-555555555555'
const OTHER = '99999999-2222-4333-8444-555555555555'
const PLAIN = `/teams/${TEAM}/artifacts/report`
const STARRED = `${PLAIN}?chat=${CHAT}`

async function withDom(run: (container: HTMLElement) => Promise<void>) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    CustomEvent: dom.CustomEvent,
    MouseEvent: dom.MouseEvent,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  try {
    await run(dom.document.body as unknown as HTMLElement)
  } finally {
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

type Entry = { label: string; href?: string; key?: string }

async function artifactTab(artifactId: string): Promise<WorkspaceTabState> {
  const { createWorkspaceTabFromNavigation } = await import('../../app/workspaceTabFactory')
  const { emptyNavigation } = await import('../../lib/appRoutes')

  return createWorkspaceTabFromNavigation(
    emptyNavigation({ kind: 'team', teamId: TEAM }, 'team.artifact', { filter: artifactId }),
  )
}

/** The dock's tab strip for one artifact, with its favorites on a server of its own. */
async function strip(
  { conversationId, artifactId = 'report', shownBy = [CHAT, OTHER], saved = [] as Entry[] },
  run: (view: {
    star: () => HTMLButtonElement | null
    press: () => Promise<void>
    menu: () => Promise<string[]>
    choose: (label: string) => Promise<void>
    favorites: () => Entry[]
  }) => Promise<void>,
) {
  await withDom(async (container) => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { api } = await import('../../api')
    const { publishSessionArtifacts, releaseSessionArtifacts } =
      await import('../../lib/sessionArtifacts')
    const { addSidebarFavorite, readSidebarFavorites, syncSidebarFavorites } =
      await import('../../lib/sidebarFavorites')
    const { WorkspaceTabs } = await import('../../app/workspace/tabs/WorkspaceTabs')
    const server = { entries: [] as Entry[], revision: 0 }
    // A team per case would hide nothing: the cache outlives the window, so empty it.
    const user = `${USER}-${crypto.randomUUID()}`
    const owner = Symbol('chat')

    api.atlasGetSidebarFavorites = async () => ({ ...server, updatedAt: null })
    api.atlasPutSidebarFavorites = async (_team, entries) => {
      server.entries = entries
      server.revision += 1

      return { ...server, updatedAt: null }
    }
    for (const entry of saved) addSidebarFavorite(user, TEAM, entry)
    await syncSidebarFavorites(user, TEAM)
    const tab = await artifactTab(artifactId)
    const root = createRoot(container)
    const noop = () => {}

    await act(() =>
      root.render(
        createElement(WorkspaceTabs, {
          userId: user,
          tabs: [tab],
          activeTabId: tab.id,
          accounts: {},
          databaseConnectionsByTeam: {},
          onSelect: noop,
          onNew: noop,
          onClose: noop,
          onDuplicate: noop,
          onCloseOthers: noop,
          onReorder: noop,
          onCopyPageUrl: noop,
          pageWindowUrl: () => null,
          conversationId,
          sidebarCollapsed: false,
        }),
      ),
    )
    // The chat publishes what it shows after the strip is already up.
    await act(() => {
      for (const sessionId of shownBy)
        publishSessionArtifacts(
          owner,
          sessionId,
          new Map([[artifactId, [{ toolCallId: `call-${sessionId}`, content: '' } as never]]]),
        )
    })
    const star = () => container.querySelector<HTMLButtonElement>('button[aria-pressed][title]')
    const items = () => [...container.ownerDocument.querySelectorAll('[role="menuitem"]')]

    try {
      await run({
        star: () => {
          const button = star()

          return button?.getAttribute('aria-label')?.includes('Favorites') ? button : null
        },
        press: () => act(() => star()?.click()),
        menu: async () => {
          await act(() => {
            container
              .querySelector('[data-page-path]')
              ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
          })

          return items().map((item) => item.textContent ?? '')
        },
        choose: (label) =>
          act(() => {
            ;(items().find((item) => item.textContent === label) as HTMLElement).click()
          }),
        favorites: () => readSidebarFavorites(user, TEAM),
      })
    } finally {
      await syncSidebarFavorites(user, TEAM)
      await act(() => root.unmount())
      for (const sessionId of shownBy) releaseSessionArtifacts(owner, sessionId)
    }
  })
}

test('the star saves the panel with its chat, and the menu shows the same state', async () => {
  await strip({ conversationId: CHAT }, async (view) => {
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'false')
    await view.press()

    assert.deepEqual(
      view.favorites().map((entry) => entry.href),
      [STARRED],
    )
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'true')
    assert.ok((await view.menu()).includes('Remove from Favorites'))
    await view.choose('Remove from Favorites')
    assert.deepEqual(view.favorites(), [])
  })
})

test('the tab menu saves the same address as the star', async () => {
  await strip({ conversationId: CHAT }, async (view) => {
    await view.menu()
    await view.choose('Add to Favorites')

    assert.deepEqual(
      view.favorites().map((entry) => entry.href),
      [STARRED],
    )
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'true')
  })
})

test('the same panel id in another chat is its own favorite', async () => {
  const saved = [{ label: 'Report', href: STARRED }]

  await strip({ conversationId: OTHER, saved }, async (view) => {
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'false')
    await view.press()

    assert.deepEqual(
      view.favorites().map((entry) => entry.href),
      [STARRED, `${PLAIN}?chat=${OTHER}`],
    )
  })
})

test('a favorite saved without its chat lights the star and is removed, not doubled', async () => {
  const saved = [{ label: 'Report', href: PLAIN }]

  await strip({ conversationId: CHAT, saved }, async (view) => {
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'true')
    await view.press()

    assert.deepEqual(view.favorites(), [])
  })
})

test('no star for a file preview', async () => {
  await strip({ conversationId: CHAT, artifactId: '~file-group-1' }, async (view) => {
    assert.equal(view.star(), null)
    assert.ok(!(await view.menu()).some((label) => label.includes('Favorites')))
  })
})

test('no star where the chat on screen does not show the panel, or there is no chat', async () => {
  for (const conversationId of [OTHER, null])
    await strip({ conversationId, shownBy: [CHAT] }, async (view) => {
      assert.equal(view.star(), null)
      assert.ok(!(await view.menu()).some((label) => label.includes('Favorites')))
    })
})

test('a starred panel not loaded yet can still be unstarred', async () => {
  const saved = [{ label: 'Report', href: STARRED }]

  await strip({ conversationId: CHAT, shownBy: [], saved }, async (view) => {
    assert.equal(view.star()?.getAttribute('aria-pressed'), 'true')
    await view.press()

    assert.deepEqual(view.favorites(), [])
  })
})

test('the sidebar lists it as a favorite, not as a pinned Bot, and opens its address', async () => {
  await withDom(async (container) => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { api } = await import('../../api')
    const { addSidebarFavorite } = await import('../../lib/sidebarFavorites')
    const { useSidebarFavorites } = await import('../../components/sidebar/use-sidebar-favorites')
    const user = `${USER}-${crypto.randomUUID()}`
    const opened: string[] = []
    let result: ReturnType<typeof useSidebarFavorites> | undefined

    api.atlasGetSidebarFavorites = async () => ({ entries: [], revision: 0, updatedAt: null })
    api.atlasPutSidebarFavorites = async (_team, entries) => ({
      entries,
      revision: 1,
      updatedAt: null,
    })
    addSidebarFavorite(user, TEAM, { label: 'Report', href: STARRED })
    const Sidebar = () => {
      result = useSidebarFavorites({
        userId: user,
        teamId: TEAM,
        teamView: true,
        sections: [],
        currentHref: null,
        onOpenPath: (href) => opened.push(href),
      })

      return null
    }
    const root = createRoot(container)

    await act(() => root.render(createElement(Sidebar)))
    assert.deepEqual(result?.botPins.order, [])
    assert.deepEqual(
      result?.favoriteItems.map((item) => item.label),
      ['Report'],
    )
    result?.favoriteItems[0]?.onActivate?.(false)
    assert.deepEqual(opened, [STARRED])
    await act(() => root.unmount())
  })
})
