import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Item, Section } from './types'
import type { ConversationLifecycleFilter } from '../../mexerica/conversation-lifecycle/contract'
import type { ServerProject } from '../../mexerica/projects/contract'

const dom = new Window()
const values = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  localStorage: dom.localStorage,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(values))
  Object.defineProperty(globalThis, key, { configurable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

let projects: ServerProject[] = [
  {
    id: 'p1',
    name: 'Loja Aurora',
    folder: 'Mexerica/p1',
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
    createdBy: 'me',
    canEdit: true,
    revision: 1,
  },
]
const catalog = () => ({
  projects,
  loading: false,
  failed: false,
  complete: true,
  retry: () => {},
})

mock.module('../../api', () => ({ api: {} }))
mock.module('../ui/toast', () => ({ toast: { apiError: () => {}, error: () => {} } }))
mock.module('./SidebarBotPins', () => ({
  SidebarBotPins: ({ children }: { children: React.ReactNode }) => children,
}))
mock.module('./sections-list', () => ({
  SidebarSectionList: ({ sections }: { sections: Section[] }) =>
    sections.flatMap((section) =>
      section.items.map((item) => createElement('div', { key: item.key }, item.label)),
    ),
}))
mock.module('../../mexerica/home/useBotSections', () => ({
  useBotSections: () => ({ ready: true, sections: [], edit: () => Promise.resolve() }),
}))
mock.module('../../mexerica/home/BotSessionGroups', () => ({
  BotSessionGroups: () => null,
  NewSessionButton: () => null,
}))
const realQueries = await import('../../mexerica/projects/queries')

mock.module('../../mexerica/projects/queries', () => ({
  ...realQueries,
  useProjectsAreaEnabled: () => true,
  useProjectCatalog: () => catalog(),
  useProjectBotEnabled: () => false,
  useProjectsEnabled: () => false,
}))
mock.module('../../mexerica/projects-area/useAreaData', () => ({
  useNativeTasks: () => ({ byProject: new Map(), settled: true }),
}))

const { SidebarPageList } = await import('./SidebarPageList')
const { createRoot } = await import('react-dom/client')

const row = (key: string, extra: Partial<Item> = {}): Item => ({
  key,
  label: key,
  enabled: true,
  ...extra,
})

async function render({
  sections = [],
  filter,
}: {
  sections?: Section[]
  filter?: ConversationLifecycleFilter
} = {}) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const ignore = () => {}

  dom.document.body.append(container)
  await act(() =>
    root.render(
      createElement(SidebarPageList, {
        page: 0,
        sections,
        onScroll: ignore,
        ...(filter && { lifecycle: { enabled: true, filter, setFilter: ignore } }),
        listProps: {
          active: 'team.agent',
          scope: { kind: 'team', teamId: 'team' },
          teamView: true,
          newChatActive: false,
          archivingIds: new Set<string>(),
          isGroupCollapsed: () => false,
          toggleGroup: ignore,
          favoriteMatch: () => undefined,
          canFavorite: () => false,
          toggleFavorite: ignore,
          onItemMenu: ignore,
          onSelect: ignore,
        },
      }),
    ),
  )

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const plus = (container: Element) =>
  [...container.querySelectorAll('button')].find(
    (button) => button.getAttribute('aria-label') === 'New project',
  )

test('with no conversations the Projects section and its empty state still show above the empty list', async () => {
  projects = []
  const view = await render()

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Projects/)
    assert.match(text, /No projects yet\./)
    assert.ok(plus(view.container))
    assert.match(text, /No Agents yet/)
  } finally {
    await view.close()
  }
})

test('the Unread filter hides Projects, and All brings it back', async () => {
  projects = []
  const sections = [
    { title: 'Channels', items: [row('agent-session:a', { bot: true, unread: true })] },
  ]
  const view = await render({ sections })
  const toggle = (label: string) =>
    [...view.container.querySelectorAll('button')].find((button) => button.textContent === label)

  try {
    assert.ok(plus(view.container))
    await act(() => toggle('Unread')?.click())
    assert.equal(plus(view.container), undefined)
    assert.doesNotMatch(view.container.textContent ?? '', /No projects yet\./)
    await act(() => toggle('All')?.click())
    assert.ok(plus(view.container))
  } finally {
    await view.close()
  }
})

test('Snoozed and Done for now hide Projects; Active shows it', async () => {
  projects = []
  for (const filter of ['snoozed', 'settled'] as const) {
    const view = await render({ filter })

    try {
      assert.equal(plus(view.container), undefined, `${filter} must hide Projects`)
      assert.doesNotMatch(view.container.textContent ?? '', /Projects/)
    } finally {
      await view.close()
    }
  }
  const active = await render({ filter: 'active' })

  try {
    assert.ok(plus(active.container))
  } finally {
    await active.close()
  }
})
