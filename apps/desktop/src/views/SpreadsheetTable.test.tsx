import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const viewport = { first: 0, height: 2 }
const errors: string[] = []
const copies: string[] = []
let reject = false

mock.module('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: Math.min(viewport.height, count - viewport.first) }, (_, i) => ({
        key: viewport.first + i,
        index: viewport.first + i,
        start: (viewport.first + i) * 28,
        end: (viewport.first + i + 1) * 28,
      })),
    getTotalSize: () => count * 28,
    scrollToIndex: (row: number) => {
      if (row >= viewport.first + viewport.height) viewport.first = row - viewport.height + 1
    },
  }),
}))
mock.module('../components/ui/toast', () => ({
  toast: { error: (message: string) => errors.push(message), success: () => undefined },
}))

Object.defineProperty(dom.navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: async (value: string) => {
      if (reject) throw new Error('Unavailable')
      copies.push(value)
    },
  },
})

const { SpreadsheetTable } = await import('./SpreadsheetTable')
const container = dom.document.createElement('div')
const root = createRoot(container as unknown as HTMLElement)

dom.document.body.append(container)

afterEach(async () => {
  await act(async () => root.render(null))
  viewport.first = 0
  viewport.height = 2
  copies.length = 0
  errors.length = 0
  reject = false
})

const sheet = {
  name: 'Sales',
  columns: 5,
  rows: [
    ['a', '', 'c', 'd', 'private 1'],
    ['e', 'f', 'g', 'h', 'private 2'],
    ['i', 'j', 'k', '', 'private 3'],
  ],
}
const expected = 'a\t\tc\td\ne\tf\tg\th\ni\tj\tk\t'
const grid = () => container.querySelector('table')!
const press = (key: string, options = {}) =>
  act(async () =>
    grid().dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true, ...options })),
  )
const mouse = (index: number, type: string, buttons: number) =>
  act(async () =>
    container
      .querySelectorAll('td')
      [index].dispatchEvent(new dom.MouseEvent(type, { bubbles: true, buttons })),
  )

test('selects a 3 by 4 rectangle with Shift and copies cells that left the viewport', async () => {
  await act(async () => root.render(<SpreadsheetTable key="sales" sheet={sheet} />))
  await mouse(0, 'mousedown', 1)
  for (let n = 0; n < 3; n++) await press('ArrowRight', { shiftKey: true })
  for (let n = 0; n < 2; n++) await press('ArrowDown', { shiftKey: true })
  assert.equal(viewport.first, 1)
  assert.equal(container.textContent?.includes('private 1'), false)
  assert.equal(container.querySelectorAll('[aria-selected="true"]').length, 8)
  await press('c', { ctrlKey: true })
  assert.deepEqual(copies, [expected])

  await act(async () =>
    root.render(<SpreadsheetTable key="other" sheet={{ ...sheet, name: 'Other' }} />),
  )
  assert.equal(container.querySelectorAll('[aria-selected="true"]').length, 0)
  await press('c', { metaKey: true })
  assert.deepEqual(copies, [expected])
})

test('keeps focus on the grid and brings the next cell into view horizontally', async () => {
  await act(async () => root.render(<SpreadsheetTable sheet={sheet} />))
  const table = grid()
  const scrollPane = table.parentElement!
  const [first, second] = table.querySelectorAll('td')
  const scrolls: unknown[][] = []

  Object.defineProperty(scrollPane, 'clientWidth', { value: 90 })
  scrollPane.getBoundingClientRect = () => new dom.DOMRect(30, 0, 90, 56)
  scrollPane.scrollBy = (...args: unknown[]) => {
    scrolls.push(args)
  }
  first.getBoundingClientRect = () => new dom.DOMRect(0, 0, 60, 28)
  second.getBoundingClientRect = () => new dom.DOMRect(105, 0, 45, 28)

  await mouse(0, 'mousedown', 1)
  assert.equal(dom.document.activeElement, table)
  assert.equal(table.getAttribute('aria-activedescendant'), first.id)
  await press('ArrowRight')
  assert.equal(table.getAttribute('aria-activedescendant'), second.id)
  await press('ArrowLeft')
  assert.equal(table.getAttribute('aria-activedescendant'), first.id)
  assert.equal(dom.document.activeElement, table)
  assert.deepEqual(scrolls, [
    [30, 0],
    [-30, 0],
  ])
})

test('supports dragging, reports a failed write, and clears with Escape', async () => {
  viewport.height = 3
  await act(async () => root.render(<SpreadsheetTable sheet={sheet} />))
  await mouse(0, 'mousedown', 1)
  await mouse(13, 'mouseover', 1)
  await mouse(13, 'mouseup', 0)
  await press('c', { metaKey: true })
  assert.deepEqual(copies, [expected])
  reject = true
  await press('c', { ctrlKey: true })
  assert.deepEqual(errors, ['Copy failed'])
  await press('Escape')
  assert.equal(container.querySelectorAll('[aria-selected="true"]').length, 0)
})

test('tells the person to select a smaller range when copy exceeds the cell budget', async () => {
  viewport.height = 101
  await act(async () =>
    root.render(
      <SpreadsheetTable
        sheet={{ name: 'Large', columns: 100, rows: Array.from({ length: 101 }, () => []) }}
      />,
    ),
  )
  await mouse(0, 'mousedown', 1)
  await mouse(10099, 'mouseover', 1)
  await press('c', { ctrlKey: true })
  assert.deepEqual(errors, ['Select fewer cells to copy'])
  assert.deepEqual(copies, [])
})
