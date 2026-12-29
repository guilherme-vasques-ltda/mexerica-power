import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SearchFilter } from './searchFilter'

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

const { SearchFilterChips } = await import('./SearchFilterChips')
const { filterShows } = await import('./searchFilter')
const { createRoot } = await import('react-dom/client')

test('five chips, the chosen one pressed, and pressing another asks for it', async () => {
  const container = dom.document.createElement('div')
  const asked: SearchFilter[] = []
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(SearchFilterChips, { filter: 'tasks', onFilter: (next) => asked.push(next) }),
    ),
  )
  const chips = [...container.querySelectorAll('button')]

  assert.deepEqual(
    chips.map((chip) => chip.textContent),
    ['All', 'Agents', 'Jobs', 'Messages', 'Inbox'],
  )
  assert.deepEqual(
    chips.map((chip) => chip.getAttribute('aria-pressed')),
    ['false', 'false', 'true', 'false', 'false'],
  )
  await act(async () => chips[4].click())
  assert.deepEqual(asked, ['inbox'])
  await act(async () => chips[3].click())
  assert.deepEqual(asked, ['inbox', 'messages'])
  await act(() => root.unmount())
})

test('All shows every kind; any other shows only its own', () => {
  assert.equal(filterShows('all', 'inbox'), true)
  assert.equal(filterShows('bots', 'bots'), true)
  assert.equal(filterShows('bots', 'tasks'), false)
  assert.equal(filterShows('inbox', 'bots'), false)
})
