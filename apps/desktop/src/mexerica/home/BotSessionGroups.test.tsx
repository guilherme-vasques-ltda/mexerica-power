import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Item } from '../../components/sidebar/types'
import type { BotSection, BotSectionsEdit } from './sections'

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
          createElement(
            'li',
            {
              key: item.key,
              'data-row': item.key,
              'data-dot': item.dot ?? '',
            },
            item.label,
            item.trailing,
          ),
        ),
      ),
    ),
}))

const { BotSessionGroups } = await import('./BotSessionGroups')
const { setSidebarStatusCounters } = await import('./sidebarStatusPreference')
const { SESSION_DRAG_TYPE } = await import('../../app/workspace/splitLayout')
const { createRoot } = await import('react-dom/client')

const bot = (id: string, label: string, extra: Partial<Item> = {}): Item => ({
  key: `agent-session:${id}`,
  label,
  enabled: true,
  bot: true,
  ...extra,
})
const defaultItems = [bot('a', 'Ana'), bot('b', 'Beto'), bot('c', 'Caio')]
let activeItems = defaultItems
const listProps = {} as never

beforeEach(() => {
  edits.length = 0
  sections = []
  activeItems = defaultItems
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
          sections: [{ items: activeItems }],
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

const statusPill = (scope: Element, kind: 'waiting' | 'failed') =>
  scope.querySelector(`[data-sidebar-status="${kind}"]`) as HTMLElement | null
const statusPills = (scope: Element) => [...scope.querySelectorAll('[data-sidebar-status]')]
const pillNumber = (el: HTMLElement) => {
  const copy = el.cloneNode(true) as HTMLElement

  for (const hidden of copy.querySelectorAll('.sr-only')) hidden.remove()

  return copy.textContent?.trim() ?? ''
}
const pillLabel = (el: HTMLElement) =>
  el.querySelector('.sr-only')?.textContent ??
  el.querySelector('[aria-label]')?.getAttribute('aria-label') ??
  ''

test('with no Session the Bots list as before, and a New Session button', async () => {
  const view = await render()

  assert.deepEqual(rows(view.container), ['agent-session:a', 'agent-session:b', 'agent-session:c'])
  assert.equal(view.container.textContent?.includes('New group'), false)
  assert.equal(view.container.textContent?.includes('My Agents'), false)
  await view.unmount()
})

test('with no Session, Capy Captains and My Bots are the two sections', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BotSessionGroups, {
        teamId: 't1',
        sections: [{ items: defaultItems }],
        listProps,
        capy: createElement('p', null, 'Captains'),
        sessions: {
          sections: [],
          edit: (change: BotSectionsEdit) => {
            edits.push(change)

            return Promise.resolve()
          },
        },
      }),
    ),
  )
  const blocks = [...container.querySelectorAll('[data-section-block]')]

  assert.deepEqual(
    blocks.map((block) => block.getAttribute('data-section-block')),
    ['capy:captains', 'bots:mine'],
  )
  assert.equal(rows(blocks[1]).length, 3)
  await act(async () => {
    blocks[1].querySelector('[data-session-drop]')?.dispatchEvent(
      dragEvent('drop', {
        [SESSION_DRAG_TYPE]: JSON.stringify({ sessionId: 'a', teamId: 't1' }),
      }),
    )
  })
  assert.deepEqual(edits, [])
  await act(() => root.unmount())
})

test('Bots appear under their Session in its order, the rest under My Bots', async () => {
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
  assert.equal(named(drops[1], 'Vazia, 0 Agents')?.getAttribute('aria-expanded'), 'true')
  assert.deepEqual(rows(drops[2]), ['agent-session:b'])
  assert.ok(drops[2].textContent?.includes('My Agents'))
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

test('a Bot dropped on a Session or on My Bots is moved; one this list does not have is not', async () => {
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

test('a Session’s menu offers rename, open or close, and delete', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }]
  const view = await render()

  await act(async () => named(view.container, 'Group options')?.click())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  const items = [...dom.document.querySelectorAll('[role="menuitem"]')].map((node) =>
    node.textContent?.trim(),
  )

  assert.deepEqual(items, ['Rename', 'Close', 'Delete group'])
  await view.unmount()
})

test('a pinned Bot dropped on a Session is unpinned and moved there, on My Bots too', async () => {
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

const statusItems = [
  bot('a', 'Ana', { dot: 'waiting' }),
  bot('b', 'Beto', { dot: 'waiting' }),
  bot('c', 'Caio', { failed: true }),
]

test('a closed Session shows the sum of waiting and failed Bots in its header', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: true, sessionIds: ['a', 'b', 'c'] }]
  activeItems = statusItems
  const view = await render()
  const [loja] = [...view.container.querySelectorAll('[data-session-drop]')]

  assert.deepEqual(rows(loja), [])
  const waiting = statusPill(loja, 'waiting') as HTMLElement
  const failed = statusPill(loja, 'failed') as HTMLElement

  assert.equal(pillNumber(waiting), '2')
  assert.equal(pillLabel(waiting), '2 waiting for you')
  assert.match(waiting.innerHTML, /\bh-5\b/)
  assert.match(waiting.innerHTML, /\bbg-action-primary\b/)
  assert.equal(pillNumber(failed), '1')
  assert.equal(pillLabel(failed), '1 failed')
  assert.ok(failed.querySelector('svg'))
  assert.match(failed.className, /text-status-danger/)
  assert.doesNotMatch(failed.className, /bg-status-danger/)
  await view.unmount()
})

test('an open Session leaves 1 waiting to the dot, shows the pill from 2 and one danger alert on failure', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a', 'b', 'c'] }]
  activeItems = statusItems
  const view = await render()
  const [loja] = [...view.container.querySelectorAll('[data-session-drop]')]
  const row = (id: string) => loja.querySelector(`[data-row="agent-session:${id}"]`) as HTMLElement

  assert.equal(statusPills(named(loja, 'Loja')?.parentElement ?? loja).length, 0)
  assert.equal(statusPill(row('a'), 'waiting'), null)
  assert.equal(row('a').getAttribute('data-dot'), 'waiting')
  assert.equal(statusPill(row('b'), 'waiting'), null)
  assert.equal(row('b').getAttribute('data-dot'), 'waiting')
  const failed = statusPill(row('c'), 'failed') as HTMLElement

  assert.equal(pillNumber(failed), '')
  assert.equal(pillLabel(failed), 'Failed')
  assert.ok(failed.querySelector('svg'))
  assert.match(failed.className, /text-status-danger/)
  assert.equal(statusPill(row('a'), 'failed'), null)
  await view.unmount()
})

test('a Bot row with one waiting sub-task shows no waiting pill, while two show the pill', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }]
  activeItems = [
    bot('a', 'Ana'),
    bot('a1', 'Conferir estoque', {
      parentKey: 'agent-session:a',
      task: true,
      dot: 'waiting',
    }),
  ]
  const one = await render()
  const oneRow = one.container.querySelector('[data-row="agent-session:a"]') as HTMLElement

  assert.equal(statusPill(oneRow, 'waiting'), null)
  await one.unmount()

  activeItems = [
    ...activeItems,
    bot('a2', 'Enviar nota', {
      parentKey: 'agent-session:a',
      task: true,
      dot: 'waiting',
    }),
  ]
  const two = await render()
  const twoRow = two.container.querySelector('[data-row="agent-session:a"]') as HTMLElement
  const waiting = statusPill(twoRow, 'waiting') as HTMLElement

  assert.equal(pillNumber(waiting), '2')
  assert.equal(pillLabel(waiting), '2 waiting for you')
  await two.unmount()
})

test('a failed Bot row replaces its own gray alert with one danger alert without a number', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['c'] }]
  activeItems = [
    bot('c', 'Caio', {
      failed: true,
      trailing: createElement('span', { 'data-own-alert': '' }, 'own alert'),
    }),
  ]
  const view = await render()
  const row = view.container.querySelector('[data-row="agent-session:c"]') as HTMLElement

  assert.equal(row.querySelector('[data-own-alert]'), null)
  const failed = statusPill(row, 'failed') as HTMLElement

  assert.equal(pillNumber(failed), '')
  assert.equal(pillLabel(failed), 'Failed')
  assert.equal(statusPills(row).length, 1)
  await view.unmount()
})

test('with the sidebar counters preference off, neither the group nor the rows show badges', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: true, sessionIds: ['a', 'b', 'c'] }]
  activeItems = statusItems
  setSidebarStatusCounters(false)
  const view = await render()

  assert.equal(statusPills(view.container).length, 0)
  await view.unmount()
})

test('a Bot row sums its waiting and failed sub-tasks even though they sit under it', async () => {
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }]
  activeItems = [
    bot('a', 'Ana'),
    bot('a1', 'Conferir estoque', {
      parentKey: 'agent-session:a',
      task: true,
      dot: 'waiting',
    }),
    bot('a12', 'Confirmar entrega', {
      parentKey: 'agent-session:a',
      task: true,
      dot: 'waiting',
    }),
    bot('a2', 'Enviar nota', { parentKey: 'agent-session:a', task: true, failed: true }),
  ]
  const view = await render()
  const row = view.container.querySelector('[data-row="agent-session:a"]') as HTMLElement
  const waiting = statusPill(row, 'waiting') as HTMLElement
  const failed = statusPill(row, 'failed') as HTMLElement

  assert.equal(pillLabel(waiting), '2 waiting for you')
  assert.equal(pillNumber(waiting), '2')
  assert.equal(pillNumber(failed), '')
  assert.equal(pillLabel(failed), 'Failed')
  await view.unmount()
})
