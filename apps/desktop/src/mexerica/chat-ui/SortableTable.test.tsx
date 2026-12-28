import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const writtenItems: Record<string, Blob>[] = []

class FakeClipboardItem {
  data: Record<string, Blob>
  constructor(data: Record<string, Blob>) {
    this.data = data
  }
}

const globals: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  IS_REACT_ACT_ENVIRONMENT: true,
  ClipboardItem: FakeClipboardItem,
  navigator: {
    userAgent: dom.navigator.userAgent,
    languages: ['en'],
    clipboard: {
      write: async (items: FakeClipboardItem[]) => {
        for (const item of items) writtenItems.push(item.data)
      },
      writeText: async () => {},
    },
  },
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis) && !(key in globals)) globals[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { MessageResponse } = await import('../../components/agent/MessageResponse')
const { createRoot } = await import('react-dom/client')

const SAMPLE_MARKDOWN = [
  '| Item | Qty | Updated |',
  '| --- | --- | --- |',
  '| Delta | 100 | 2026-03-01 |',
  '| Alpha | 2 | 2026-01-15 |',
  '| Beta | 10 | 2026-02-10 |',
].join('\n')

function rowFirstCells(container: Element): string[] {
  return [...container.querySelectorAll('tbody tr')].map(
    (tr) => tr.querySelector('td')?.textContent?.trim() ?? '',
  )
}

function menuItemLabels(): string[] {
  return [...dom.document.querySelectorAll('[role="menuitem"]')].map(
    (item) => item.textContent?.trim() ?? '',
  )
}

async function openCopyMenu(container: Element): Promise<void> {
  const copyButton = container.querySelector(
    'button[aria-label="Copy table"], button[aria-label="Copied"]',
  ) as HTMLButtonElement | null

  assert.ok(copyButton)
  await act(async () => {
    copyButton.dispatchEvent(new dom.PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    copyButton.dispatchEvent(new dom.MouseEvent('mousedown', { bubbles: true, button: 0 }))
    copyButton.click()
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  assert.ok(dom.document.querySelector('[role="menuitem"]'))
}

async function mountMarkdown(markdown: string, streaming = false) {
  writtenItems.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MessageResponse, { streaming, children: markdown })))

  return {
    container,
    unmount() {
      act(() => root.unmount())
      dom.document.body.innerHTML = ''
    },
  }
}

test('markdown table renders controls and sorts asc → desc → original with aria-sort', async () => {
  const view = await mountMarkdown(SAMPLE_MARKDOWN)

  try {
    assert.ok(view.container.querySelector('button[aria-label="Copy table"]'))
    assert.ok(view.container.querySelector('button[aria-label="Download as CSV"]'))
    assert.ok(view.container.querySelector('button[aria-label="View fullscreen"]'))

    assert.deepEqual(rowFirstCells(view.container), ['Delta', 'Alpha', 'Beta'])

    const qtyHeader = view.container.querySelectorAll('thead th')[1]
    const qtyButton = qtyHeader?.querySelector('button')

    assert.ok(qtyHeader && qtyButton)
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'none')

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'ascending')
    assert.deepEqual(rowFirstCells(view.container), ['Alpha', 'Beta', 'Delta'])

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'descending')
    assert.deepEqual(rowFirstCells(view.container), ['Delta', 'Beta', 'Alpha'])

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'none')
    assert.deepEqual(rowFirstCells(view.container), ['Delta', 'Alpha', 'Beta'])
  } finally {
    view.unmount()
  }
})

test('incomplete streaming table renders without throwing and disables controls', async () => {
  const view = await mountMarkdown('| Name | Value |\n| --- | --- |\n| Partial', true)

  try {
    const copyButton = view.container.querySelector(
      'button[aria-label="Copy table"]',
    ) as HTMLButtonElement | null
    const downloadButton = view.container.querySelector(
      'button[aria-label="Download as CSV"]',
    ) as HTMLButtonElement | null

    assert.ok(copyButton && downloadButton)
    assert.equal(copyButton.disabled, true)
    assert.equal(downloadButton.disabled, true)
  } finally {
    view.unmount()
  }
})

test('copy menu lists all 6 formats when ClipboardItem is available', async () => {
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    writable: true,
    value: FakeClipboardItem,
  })
  const view = await mountMarkdown(SAMPLE_MARKDOWN)

  try {
    await openCopyMenu(view.container)
    assert.deepEqual(menuItemLabels(), [
      'Copy as Markdown',
      'Copy as TSV',
      'Copy as CSV',
      'Copy as HTML',
      'Copy for chat',
      'Copy as PNG',
    ])
  } finally {
    view.unmount()
  }
})

test('copy menu hides Copy as PNG when ClipboardItem is unavailable', async () => {
  Reflect.deleteProperty(globalThis, 'ClipboardItem')
  const view = await mountMarkdown(SAMPLE_MARKDOWN)

  try {
    await openCopyMenu(view.container)
    assert.deepEqual(menuItemLabels(), [
      'Copy as Markdown',
      'Copy as TSV',
      'Copy as CSV',
      'Copy as HTML',
      'Copy for chat',
    ])
  } finally {
    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      writable: true,
      value: FakeClipboardItem,
    })
    view.unmount()
  }
})

test('copy as HTML and copy for chat write text/plain and text/html payloads', async () => {
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    writable: true,
    value: FakeClipboardItem,
  })
  const view = await mountMarkdown(SAMPLE_MARKDOWN)

  try {
    await openCopyMenu(view.container)
    const htmlItem = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Copy as HTML',
    ) as HTMLElement | undefined

    assert.ok(htmlItem)
    await act(async () => {
      htmlItem.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    assert.equal(writtenItems.length, 1)
    const htmlPlain = await writtenItems[0]['text/plain'].text()
    const htmlRich = await writtenItems[0]['text/html'].text()

    assert.ok(htmlPlain.startsWith('<table dir="ltr" style="border-collapse:collapse">'))
    assert.ok(htmlRich.startsWith('<meta charset="utf-8"><table dir="ltr"'))
    assert.ok(htmlRich.includes('>Item</th>'))
    assert.ok(!htmlRich.includes('<svg'))
    assert.ok(htmlRich.includes('Delta'))

    await openCopyMenu(view.container)
    const chatItem = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Copy for chat',
    ) as HTMLElement | undefined

    assert.ok(chatItem)
    await act(async () => {
      chatItem.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    assert.equal(writtenItems.length, 2)
    const chatPlain = await writtenItems[1]['text/plain'].text()
    const chatRich = await writtenItems[1]['text/html'].text()

    assert.ok(chatPlain.startsWith('```\n'))
    assert.ok(chatPlain.endsWith('\n```'))
    assert.ok(chatPlain.includes('Delta'))
    assert.ok(chatRich.startsWith('<meta charset="utf-8"><pre>'))
    assert.ok(chatRich.endsWith('</pre>'))
  } finally {
    view.unmount()
  }
})

test('copy as PNG invokes clipboard.write with an image/png ClipboardItem', async () => {
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    writable: true,
    value: FakeClipboardItem,
  })
  const view = await mountMarkdown(SAMPLE_MARKDOWN)

  try {
    await openCopyMenu(view.container)
    const pngItem = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Copy as PNG',
    ) as HTMLElement | undefined

    assert.ok(pngItem)
    await act(async () => {
      pngItem.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    assert.equal(writtenItems.length, 1)
    assert.ok('image/png' in writtenItems[0])
  } finally {
    view.unmount()
  }
})

test('a chart can show its numbers, sort them and return to the plot in the same reply', async () => {
  const { Chart } = await import('../../components/agent/Chart')
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(Chart, {
        payload: {
          type: 'bar',
          title: 'Visits',
          xKey: 'hour',
          series: [
            { key: 'current', label: 'This week' },
            { key: 'previous', label: 'Last week' },
          ],
          data: [
            { hour: '10h', current: 184, previous: 143, other: 'private note' },
            { hour: '9h', current: 116, previous: null, other: 'private note' },
          ],
        },
      }),
    ),
  )
  const [chart, table] = host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')

  assert.equal(chart.getAttribute('aria-pressed'), 'true')
  await act(async () => table.click())
  assert.equal(table.getAttribute('aria-pressed'), 'true')
  assert.match(host.querySelector('thead')?.textContent ?? '', /This week.*Last week/)
  assert.deepEqual(rowFirstCells(host), ['10h', '9h'])
  assert.match(host.querySelector('tbody')?.textContent ?? '', /184.*143.*116.*—/)
  assert.doesNotMatch(host.textContent ?? '', /private note/)
  const sort = host.querySelectorAll<HTMLButtonElement>('th button')[1]

  await act(async () => sort.click())
  assert.deepEqual(rowFirstCells(host), ['9h', '10h'])
  await act(async () => chart.click())
  assert.equal(host.querySelector('table'), null)
  assert.equal(chart.getAttribute('aria-pressed'), 'true')
  await act(async () => root.unmount())
  host.remove()
})
