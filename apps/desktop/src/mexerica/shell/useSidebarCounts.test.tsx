// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Item, Section } from '../../components/sidebar/types'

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

const badges: number[] = []
let inbox = 0

mock.module('../../api', () => ({
  api: {
    appSetDockBadge: (count: number) => {
      badges.push(count)

      return Promise.resolve()
    },
  },
}))
mock.module('../../components/sidebar/use-inbox-badge', () => ({ useInboxBadge: () => inbox }))

const { sidebarCounts, useSidebarCounts } = await import('./useSidebarCounts')
const { createRoot } = await import('react-dom/client')

const item = (fields: Partial<Item>) => ({ enabled: true, label: 'x', ...fields }) as Item
const sections: Section[] = [
  {
    title: 'Channels',
    items: [
      item({ key: 'a', channel: true, unread: true }),
      // The same Bot twice counts once.
      item({ key: 'a', channel: true, unread: true }),
      item({ key: 'b', channel: true, unread: true, dot: 'waiting' }),
      item({ key: 'c', channel: true, unread: true, botNested: true }),
      item({ key: 'd', channel: true, unread: false }),
    ],
  },
  {
    title: 'Tasks',
    items: [
      item({ key: 't1', task: true, taskState: 'attention' }),
      item({ key: 't2', task: true, taskState: 'attention', dot: 'waiting', unread: true }),
      item({ key: 't3', task: true, bot: true, taskState: 'attention' } as Partial<Item>),
      item({ key: 't4', task: true, taskState: 'working', unread: true }),
      item({ key: 't5', task: true, taskState: 'idle', unread: true }),
    ],
  },
]

test('the tab counts unread Bots and Tasks including running work, then the Inbox', () => {
  // A question waiting on the viewer counts on the Inbox alone.
  assert.deepEqual(sidebarCounts(sections, 4), [1, 2, 4])
  assert.deepEqual(sidebarCounts([], 0), [0, 0, 0])
})

test('the Dock badge is set once for a total and reset to 0 on unmount', async () => {
  inbox = 2
  badges.length = 0
  let counts: readonly number[] = []

  function Harness({ teamSections }: { teamSections: Section[] }) {
    counts = useSidebarCounts(teamSections, 'team')

    return null
  }

  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Harness, { teamSections: sections })))
  // A re-render with the same total does not set it again.
  await act(() => root.render(createElement(Harness, { teamSections: [...sections] })))
  assert.deepEqual(counts, [1, 2, 2])
  assert.deepEqual(badges, [4])
  await act(() => root.unmount())
  assert.deepEqual(badges, [4, 0])
})
