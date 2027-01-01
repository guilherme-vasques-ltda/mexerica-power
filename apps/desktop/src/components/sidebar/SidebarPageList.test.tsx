// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { addedProjects } from '../../lib/taskProjects'
import { MAX_SECTIONS } from '../../mexerica/home/sections'

import type { Item, ItemMenuRequest, Section } from './types'

let picked = 0
let sessionCount = 0
let botPins:
  | {
      bots: Item[]
      pinned: (item: Item) => boolean
      onItemMenu: (menu: ItemMenuRequest) => void
    }
  | undefined

mock.module('../../mexerica/home/useBotSections', () => ({
  useBotSections: () => ({ ready: true, sections: Array(sessionCount) }),
}))
mock.module('../../api', () => ({
  api: {
    selectLocalFolder: async () => {
      picked++

      return ['/work/example']
    },
  },
}))
mock.module('../ui/toast', () => ({ toast: { apiError: () => {} } }))
mock.module('./SidebarBotPins', () => ({
  SidebarBotPins: (props: NonNullable<typeof botPins>) => {
    botPins = props

    return null
  },
}))
mock.module('./sections-list', () => ({
  SidebarSectionList: ({ sections }: { sections: Section[] }) =>
    sections.flatMap((section) =>
      section.items.map((item) => createElement('div', { key: item.key }, item.label)),
    ),
}))

test('an empty Tasks page can pick a project folder and still start a plain task', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    navigator: dom.navigator,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    HTMLButtonElement: dom.HTMLButtonElement,
    SVGElement: dom.SVGElement,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { SidebarPageList } = await import('./SidebarPageList')
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const selected: string[] = []
  const teamId = 'folder-button-regression'

  const render = (partial: boolean, onOpenArchive?: () => void) =>
    act(() =>
      root.render(
        createElement(SidebarPageList, {
          onOpenArchive,
          page: 1,
          sections: [],
          partial,
          onScroll: () => {},
          listProps: {
            scope: { kind: 'team', teamId },
            active: 'team.agent',
            teamView: true,
            newChatActive: true,
            archivingIds: new Set<string>(),
            isGroupCollapsed: () => false,
            toggleGroup: () => {},
            favoriteMatch: () => {},
            canFavorite: () => false,
            toggleFavorite: () => {},
            onItemMenu: () => {},
            onSelect: (key) => selected.push(key),
          },
        }),
      ),
    )
  const state = () => container.querySelector('.t-skel')?.getAttribute('data-state')

  try {
    await render(true)
    assert.equal(state(), 'loading', 'tasks may still be on a page not read yet')
    await render(false)
    assert.equal(state(), 'ready')
    const archived = () => container.querySelector('[aria-label="Archived"]')

    assert.equal(archived(), null, 'nothing archived, no button')
    let opened = 0

    await render(false, () => {
      opened += 1
    })
    await act(async () => (archived() as unknown as HTMLElement).click())
    assert.equal(opened, 1)
    const add = container.querySelector('[aria-label="Add project"]')

    assert.ok(add, 'folder picker must exist before the first task or project')
    await act(async () => (add as unknown as HTMLElement).click())
    assert.equal(picked, 0, 'opening the explanation must not launch the native picker')
    assert.ok(dom.document.body.textContent?.includes('Group related jobs in a local folder.'))
    const choose = [...dom.document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Choose folder',
    )

    assert.ok(choose)
    await act(async () => (choose as unknown as HTMLElement).click())
    assert.equal(picked, 1)
    assert.deepEqual(addedProjects(teamId), ['/work/example'])
    await act(() =>
      (container.querySelector('[aria-label="New job"]') as unknown as HTMLElement).click(),
    )
    assert.deepEqual(selected, ['team.agent'])
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

const row = (key: string, extra: Partial<Item>): Item => ({
  key,
  label: key,
  enabled: true,
  ...extra,
})

test('unread mode flattens Jobs, keeps an open conversation, and hides outside Active', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.getOwnPropertyDescriptors(globalThis)

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const { createRoot } = await import('react-dom/client')
  const { SidebarPageList } = await import('./SidebarPageList')
  const root = createRoot(container as unknown as HTMLElement)
  const ignore = () => {}
  const render = (
    filter: 'active' | 'snoozed' = 'active',
    active = 'agent-session:open',
    unread = true,
    page: 0 | 1 = 1,
  ) =>
    act(() =>
      root.render(
        createElement(SidebarPageList, {
          key: page,
          page,
          sections: [
            {
              title: 'Tasks',
              items: [
                row('agent-session:open', { task: true }),
                row('agent-session:grouped', { task: true, unread, parentKey: 'project' }),
                row('agent-session:waiting', { task: true, unread: true, dot: 'waiting' }),
              ],
            },
            {
              title: 'Channels',
              items: [row('agent-session:pinned', { bot: true, unread: true })],
            },
          ],
          onScroll: ignore,
          lifecycle: { enabled: true, filter, setFilter: ignore },
          listProps: {
            active,
            scope: { kind: 'team', teamId: 'team' },
            teamView: true,
            newChatActive: false,
            archivingIds: new Set<string>(),
            isGroupCollapsed: () => true,
            toggleGroup: ignore,
            favoriteMatch: (item) => ({ key: item.key, label: item.label }),
            canFavorite: () => true,
            toggleFavorite: ignore,
            onItemMenu: ignore,
            onSelect: ignore,
          },
        }),
      ),
    )
  const unreadButton = () =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Unread')

  try {
    await render()
    assert.equal(unreadButton()?.getAttribute('aria-pressed'), 'false')
    await act(() => unreadButton()?.click())
    assert.match(container.textContent ?? '', /agent-session:open.*agent-session:grouped/)
    assert.doesNotMatch(container.textContent ?? '', /agent-session:waiting/)

    await render('snoozed')
    assert.equal(unreadButton(), undefined)
    await render('active', '', false)
    assert.match(container.textContent ?? '', /Nothing to read/)

    await render('active', '', false, 0)
    await act(() => unreadButton()?.click())
    assert.match(container.textContent ?? '', /agent-session:pinned/)
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const key of Object.keys(values)) {
      const descriptor = original[key]

      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

test('a stored Task pin under a Bot stays out of the Bot pin shelf', async () => {
  const { SidebarPageList } = await import('./SidebarPageList')
  const { renderToStaticMarkup } = await import('react-dom/server')

  const requests: ItemMenuRequest[] = []

  const view = () =>
    createElement(SidebarPageList, {
      page: 0,
      sections: [
        {
          title: 'Channels',
          action: createElement('button', { 'aria-label': 'New' }),
          items: [
            row('agent-session:bot', { bot: true }),
            row('agent-session:chat', { channel: true }),
            row('agent-session:task', {
              botNested: true,
              task: true,
              parentKey: 'agent-session:chat',
            }),
          ],
        },
      ],
      onScroll: () => {},
      listProps: {
        scope: { kind: 'team', teamId: 'pin-shelf' },
        active: 'team.agent',
        teamView: true,
        newChatActive: false,
        archivingIds: new Set<string>(),
        isGroupCollapsed: () => false,
        toggleGroup: () => {},
        // Every row has a stored pin, as an older Task pin does.
        favoriteMatch: (item) => ({ label: item.label, key: item.key }),
        canFavorite: () => true,
        toggleFavorite: () => {},
        onItemMenu: (menu) => requests.push(menu),
        onSelect: () => {},
      },
    })

  assert.match(
    renderToStaticMarkup(view()),
    /Conversations<\/h3>.*aria-label="New group".*aria-label="New".*<nav/,
  )
  sessionCount = MAX_SECTIONS
  assert.doesNotMatch(renderToStaticMarkup(view()), /aria-label="New group"/)
  sessionCount = 0
  assert.ok(botPins)
  assert.deepEqual(
    botPins.bots.filter(botPins.pinned).map((item) => item.key),
    ['agent-session:bot', 'agent-session:chat'],
  )
  const bot = botPins.bots[0]

  assert.ok(bot)

  botPins.onItemMenu({ item: bot, x: 25, y: 40 })
  assert.deepEqual(requests, [{ item: bot, x: 25, y: 40 }])
})
