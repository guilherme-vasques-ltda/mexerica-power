import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const { MessageResponse } = await import('../../components/agent/MessageResponse')

const SAMPLE_MARKDOWN = [
  '| Item | Qty | Updated |',
  '| --- | --- | --- |',
  '| Delta | 100 | 2026-03-01 |',
  '| Alpha | 2 | 2026-01-15 |',
  '| Beta | 10 | 2026-02-10 |',
].join('\n')

function mountDom() {
  const dom = new Window()
  const values = {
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
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }

  return {
    dom,
    cleanup() {
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    },
  }
}

function rowFirstCells(container: Element): string[] {
  return [...container.querySelectorAll('tbody tr')].map(
    (tr) => tr.querySelector('td')?.textContent?.trim() ?? '',
  )
}

test('markdown table renders controls and sorts asc → desc → original with aria-sort', async () => {
  const { dom, cleanup } = mountDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(createElement(MessageResponse, { streaming: false, children: SAMPLE_MARKDOWN })),
    )

    assert.ok(container.querySelector('button[aria-label="Copy table"]'))
    assert.ok(container.querySelector('button[aria-label="Download as CSV"]'))
    assert.ok(container.querySelector('button[aria-label="View fullscreen"]'))

    assert.deepEqual(rowFirstCells(container), ['Delta', 'Alpha', 'Beta'])

    const qtyHeader = container.querySelectorAll('thead th')[1]
    const qtyButton = qtyHeader?.querySelector('button')

    assert.ok(qtyHeader && qtyButton)
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'none')

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'ascending')
    assert.deepEqual(rowFirstCells(container), ['Alpha', 'Beta', 'Delta'])

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'descending')
    assert.deepEqual(rowFirstCells(container), ['Delta', 'Beta', 'Alpha'])

    await act(() => {
      qtyButton.click()
    })
    assert.equal(qtyHeader.getAttribute('aria-sort'), 'none')
    assert.deepEqual(rowFirstCells(container), ['Delta', 'Alpha', 'Beta'])
  } finally {
    act(() => root.unmount())
    cleanup()
  }
})

test('incomplete streaming table renders without throwing and disables controls', async () => {
  const { dom, cleanup } = mountDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        createElement(MessageResponse, {
          streaming: true,
          children: '| Name | Value |\n| --- | --- |\n| Partial',
        }),
      ),
    )

    const copyButton = container.querySelector(
      'button[aria-label="Copy table"]',
    ) as HTMLButtonElement | null
    const downloadButton = container.querySelector(
      'button[aria-label="Download as CSV"]',
    ) as HTMLButtonElement | null

    assert.ok(copyButton && downloadButton)
    assert.equal(copyButton.disabled, true)
    assert.equal(downloadButton.disabled, true)
  } finally {
    act(() => root.unmount())
    cleanup()
  }
})
