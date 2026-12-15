import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BotSection, BotSectionsEdit } from './sections'
import type { Item } from '../../components/sidebar/types'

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

const edits: BotSectionsEdit[] = []
let sections: BotSection[] = []

mock.module('./useBotSections', () => ({
  useBotSections: () => ({
    ready: true,
    sections,
    edit: (change: BotSectionsEdit) => {
      edits.push(change)

      return Promise.resolve()
    },
  }),
}))
mock.module('../../components/sidebar/sections-list', () => ({
  SidebarSectionList: ({ sections: shown }: { sections: { items: Item[] }[] }) =>
    createElement(
      'ul',
      null,
      shown.flatMap((entry) =>
        entry.items.map((item) =>
          createElement('li', { key: item.key, 'data-row': item.key }, item.label),
        ),
      ),
    ),
}))

const { BotSessionGroups } = await import('./BotSessionGroups')
const { SESSION_DRAG_TYPE } = await import('../../app/workspace/splitLayout')
const { createRoot } = await import('react-dom/client')

const bot = (id: string, label: string, extra: Partial<Item> = {}): Item => ({
  key: `agent-session:${id}`,
  label,
  enabled: true,
  bot: true,
  ...extra,
})
const items = [bot('a', 'Ana'), bot('b', 'Beto'), bot('c', 'Caio')]
const listProps = {} as never

beforeEach(() => {
  edits.length = 0
  sections = []
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
})

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const draw = () =>
    act(() =>
      root.render(
        createElement(BotSessionGroups, {
          teamId: 't1',
          sections: [{ items }],
          listProps,
          sessions: {
            sections,
            edit: (change: BotSectionsEdit) => {
              edits.push(change)

              return Promise.resolve()
            },
          },
        }),
      ),
    )

  await draw()

  return { container, draw, unmount: () => act(() => root.unmount()) }
}

const rows = (scope: Element) =>
  [...scope.querySelectorAll('[data-row]')].map((row) => row.getAttribute('data-row'))

function dragEvent(type: string, data: Record<string, string>) {
  const event = new dom.Event(type, { bubbles: true, cancelable: true }) as unknown as Event & {
    dataTransfer: unknown
  }

  event.dataTransfer = {
    types: Object.keys(data),
    getData: (key: string) => data[key] ?? '',
    dropEffect: 'none',
  }

  return event
}

const named = (scope: Element, label: string) =>
  [...scope.querySelectorAll('button')].find((node) =>
    node.getAttribute('aria-label')?.startsWith(label),
  ) as HTMLButtonElement | undefined

test('with no Session the Bots list as before, and a New Session button', async () => {
  const view = await render()

  assert.deepEqual(rows(view.container), ['agent-session:a', 'agent-session:b', 'agent-session:c'])
  assert.equal(view.container.textContent?.includes('New Session'), false)
  assert.equal(view.container.textContent?.includes('No session'), false)
  await view.unmount()
})

test('Bots appear under their Session in its order, the rest under No session', async () => {
  sections = [
    { id: 's1', name: 'Loja', collapsed: false, sessionIds: ['c', 'a'] },
    { id: 's2', name: 'Vazia', collapsed: false, sessionIds: [] },
  ]
  const view = await render()
  const drops = [...view.container.querySelectorAll('[data-session-drop]')]

  assert.equal(drops.length, 3)
  assert.deepEqual(rows(drops[0]), ['agent-session:c', 'agent-session:a'])
  assert.equal(drops[1].children.length, 1)
  assert.equal(drops[1].textContent, 'Vazia0')
  assert.equal(named(drops[1], 'Vazia, 0 Bots')?.getAttribute('aria-expanded'), 'true')
  assert.deepEqual(rows(drops[2]), ['agent-session:b'])
  assert.ok(drops[2].textContent?.includes('No session'))
  await view.unmount()
})

test('a Session that is closed hides its Bots, and its title opens it', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: true, sessionIds: ['a'] }]
  const view = await render()
  const drops = [...view.container.querySelectorAll('[data-session-drop]')]

  assert.deepEqual(rows(drops[0]), [])
  await act(async () => named(view.container, 'Loja')?.click())
  assert.deepEqual(edits, [{ kind: 'setCollapsed', id: 's1', collapsed: false }])
  await view.unmount()
})

test('a Bot dropped on a Session or on No session is moved; one this list does not have is not', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: [] }]
  const view = await render()
  const [loja, none] = [...view.container.querySelectorAll('[data-session-drop]')]
  const drop = (target: Element, sessionId: string, teamId = 't1') =>
    act(async () => {
      target.dispatchEvent(
        dragEvent('drop', { [SESSION_DRAG_TYPE]: JSON.stringify({ sessionId, teamId }) }),
      )
    })

  await drop(loja, 'a')
  await drop(none, 'b')
  await drop(loja, 'never-listed')
  await drop(loja, 'c', 'other-team')
  assert.deepEqual(edits, [
    { kind: 'move', sessionId: 'a', sectionId: 's1' },
    { kind: 'move', sessionId: 'b', sectionId: null },
  ])
  await view.unmount()
})

test('the hint closes for good', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }]
  const view = await render()

  assert.equal(view.container.textContent?.includes('Drag a Bot onto a Session'), false)
  dom.localStorage.setItem('mexerica.sessions.hint.t1', 'dismissed')
  await view.draw()
  assert.equal(view.container.textContent?.includes('Drag a Bot onto a Session'), false)
  await view.unmount()
})

test('a Session’s menu offers rename, open or close, and delete', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }]
  const view = await render()

  await act(async () => named(view.container, 'Session options')?.click())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  const items = [...dom.document.querySelectorAll('[role="menuitem"]')].map((node) =>
    node.textContent?.trim(),
  )

  assert.deepEqual(items, ['Rename', 'Close', 'Delete Session'])
  await view.unmount()
})

test('a pinned Bot dropped on a Session is unpinned and moved there, on No session too', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: [] }]
  const unpinned: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BotSessionGroups, {
        teamId: 't1',
        sections: [{ items: [bot('b', 'Beto')] }],
        listProps,
        pinned: { items: [bot('a', 'Ana')], unpin: (item: Item) => unpinned.push(item.key) },
        sessions: {
          sections,
          edit: (change: BotSectionsEdit) => {
            edits.push(change)

            return Promise.resolve()
          },
        },
      }),
    ),
  )
  const [loja, none] = [...container.querySelectorAll('[data-session-drop]')]
  const drop = (target: Element, sessionId: string) =>
    act(async () => {
      target.dispatchEvent(
        dragEvent('drop', {
          [SESSION_DRAG_TYPE]: JSON.stringify({ sessionId, teamId: 't1' }),
        }),
      )
    })

  await drop(loja, 'a')
  await drop(none, 'a')
  await drop(loja, 'never-listed')
  assert.deepEqual(unpinned, ['agent-session:a', 'agent-session:a'])
  assert.deepEqual(edits, [
    { kind: 'move', sessionId: 'a', sectionId: 's1' },
    { kind: 'move', sessionId: 'a', sectionId: null },
  ])
  await act(() => root.unmount())
})
