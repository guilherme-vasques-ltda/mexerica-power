// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

import type { WorkspacePaneValue } from '../../app/workspace/WorkspacePaneContext'
import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/useReadyUpdate', () => ({
  useReadyUpdate: () => null,
  useUpdaterState: () => ({ kind: 'idle' }),
}))
mock.module('../../components/useChangelog', () => ({
  useChangelog: () => ({
    entries: [],
    unread: false,
    markSeen: () => {},
    readerEntry: null,
    openEntry: () => {},
    closeReader: () => {},
  }),
}))

const { WindowWithTopBar } = await import('./TopBar')
const { useSidebarHeader } = await import('./useTopBar')
const { NoTeamSidebar } = await import('../../components/sidebar/NoTeamSidebar')
const { WorkspacePaneContext } = await import('../../app/workspace/WorkspacePaneContext')
const { createSidebarSlot } = await import('../../app/workspace/sidebarSlot')
const { createRoot } = await import('react-dom/client')

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node))

  return {
    container,
    rerender: (next: ReactNode) => act(() => root.render(next)),
    unmount: () => act(() => root.unmount()),
  }
}

const noop = () => undefined

const named = (scope: Element | null, name: string) =>
  [...(scope?.querySelectorAll('button') ?? [])].find(
    (button) => button.getAttribute('aria-label') === name,
  )

/** The sidebar's hand-over, as `Sidebar` does it, drawing whatever it returns in its `<aside>`. */
function ListWithHeader() {
  const header = useSidebarHeader({
    collapsed: false,
    onToggleCollapse: noop,
    teamSegment: { label: 'Example team' },
  })

  return createElement('aside', null, header)
}

test('under the top bar the list draws no header; the bar holds the sidebar toggle', async () => {
  const view = await render(
    createElement(WindowWithTopBar, { topBar: createSidebarSlot() }, createElement(ListWithHeader)),
  )

  try {
    const aside = view.container.querySelector('aside')
    const bar = view.container.querySelector('header[data-mexerica-top-bar]')

    assert.equal(named(aside, 'Hide sidebar'), undefined)
    assert.ok(named(bar, 'Hide sidebar'), 'the top bar shows the toggle')
    assert.ok(bar?.textContent?.includes('Example team'))
  } finally {
    await view.unmount()
  }
})

test('with no top bar the list keeps its own header', async () => {
  const view = await render(createElement(ListWithHeader))

  try {
    assert.ok(named(view.container.querySelector('aside'), 'Hide sidebar'))
  } finally {
    await view.unmount()
  }
})

// Pane a is loading (the bar shows a skeleton), pane b is not ("Create or join team").
const createButton = (root: Element) =>
  [...root.querySelectorAll('header button')].find(
    (button) => button.textContent?.trim() === 'Create or join team',
  )

const pane = (paneId: string, active: boolean) => ({ paneId, active }) as WorkspacePaneValue

/** Two panes, each drawing the no-team sidebar; `loadingIn` names the one still loading teams. */
function twoPanes(activeId: string, loadingIn: string) {
  return ['a', 'b'].map((id) =>
    createElement(
      WorkspacePaneContext.Provider,
      { key: id, value: pane(id, id === activeId) },
      createElement(NoTeamSidebar, {
        loading: id === loadingIn,
        onLogout: noop,
        onCreateTeam: noop,
      }),
    ),
  )
}

test("an inactive pane's no-team sidebar does not overwrite the active pane's top bar", async () => {
  const slot = createSidebarSlot()
  const tree = (activeId: string) =>
    createElement(
      WindowWithTopBar,
      { topBar: slot },
      createElement(Fragment, null, ...twoPanes(activeId, 'a')),
    )
  const view = await render(tree('a'))

  try {
    // b renders after a; were it to show, its "Create or join team" would win.
    assert.equal(createButton(view.container), undefined, 'the active pane a keeps the bar')
    await view.rerender(tree('b'))
    assert.ok(createButton(view.container), 'once b is active, its bar shows')
    await view.rerender(tree('a'))
    assert.equal(createButton(view.container), undefined)
  } finally {
    await view.unmount()
  }
})

test('under the top bar the list card starts with the search field', async () => {
  const calls: string[] = []

  function ListWithSearch() {
    const header = useSidebarHeader({ collapsed: false, onSearch: () => calls.push('search') })

    return createElement('aside', null, header)
  }

  const view = await render(
    createElement(WindowWithTopBar, { topBar: createSidebarSlot() }, createElement(ListWithSearch)),
  )

  try {
    const bar = view.container.querySelector('header[data-mexerica-top-bar]')
    const field = named(view.container.querySelector('aside'), 'Search')

    assert.equal(named(bar, 'Search'), undefined, 'the top bar has no search button any more')
    assert.ok(field)
    await act(() => field.click())
    assert.deepEqual(calls, ['search'])
  } finally {
    await view.unmount()
  }
})

test('BERGA’s row comes first in the list card, above the search field, and is left out without one', async () => {
  function List({ berga }: { berga?: ReactNode }) {
    const header = useSidebarHeader({ collapsed: false, onSearch: noop, berga })

    return createElement('aside', null, header)
  }

  const row = createElement('div', { 'data-berga-row': '' }, 'BERGA')
  const view = await render(
    createElement(
      WindowWithTopBar,
      { topBar: createSidebarSlot() },
      createElement(List, { berga: row }),
    ),
  )

  try {
    const aside = view.container.querySelector('aside')
    const first = aside?.firstElementChild
    const field = named(aside, 'Search')

    assert.ok(first?.hasAttribute('data-berga-row'), 'BERGA is the first thing in the card')
    assert.ok(field)
    assert.ok(
      first.compareDocumentPosition(field as unknown as Node) & 4,
      'the search field follows BERGA',
    )
    await view.rerender(
      createElement(
        WindowWithTopBar,
        { topBar: createSidebarSlot() },
        createElement(List, { berga: undefined }),
      ),
    )
    assert.equal(view.container.querySelector('[data-berga-row]'), null)
  } finally {
    await view.unmount()
  }
})
