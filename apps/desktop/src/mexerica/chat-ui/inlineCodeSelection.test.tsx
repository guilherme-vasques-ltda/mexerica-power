import { afterEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'https://mexerica.local' })

Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  MouseEvent: dom.MouseEvent,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})

const { createRoot } = await import('react-dom/client')
const { MessageResponse } = await import('../../components/agent/MessageResponse')
const container = document.createElement('div')

document.body.append(container)

let root: Root

async function render(markdown: string, streaming = false, selectInlineCode = true) {
  root = createRoot(container)
  await act(() =>
    root.render(
      createElement(MessageResponse, { streaming, selectInlineCode, children: markdown }),
    ),
  )
}

afterEach(() => {
  act(() => root.unmount())
  window.getSelection()?.removeAllRanges()
  localStorage.clear()
})

function get(selector: string) {
  const target = container.querySelector(selector)

  if (!target) throw new Error(`Missing ${selector}`)

  return target
}

function mouse(target: Element, type: string, options?: MouseEventInit) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, detail: 2, ...options }))
}

function doubleClick(target: Element, options?: MouseEventInit) {
  mouse(target, 'mousedown')
  mouse(target, 'dblclick', options)
}

test.each([false, true])(
  'selects only the clicked highlight (streaming: %s)',
  async (streaming) => {
    await render(
      'Use o cupom `FEIRA-2026-SUL`. Compare `ação 2.0` e `edição sul`.  \n`FIM-DO-DIA`.',
      streaming,
    )

    for (const [index, text] of [
      'FEIRA-2026-SUL',
      'ação 2.0',
      'edição sul',
      'FIM-DO-DIA',
    ].entries()) {
      const code = container.querySelectorAll('code')[index]

      doubleClick(code.firstElementChild ?? code)
      expect(window.getSelection()?.toString()).toBe(text)
    }
  },
)

test('leaves manual selections, links, plain text and long code to the browser', async () => {
  await render(
    [
      'Use `FEIRA-2026-SUL`, [`AÇÃO-SUL`](https://example.com) e `trecho longo '.concat(
        'comprido '.repeat(12),
        '`.',
      ),
      '```text\nbloco de código\n```',
    ].join('\n\n'),
  )
  const selection = window.getSelection()!
  const coupon = get('p code')
  const range = document.createRange()

  range.setStart(coupon.firstChild!, 0)
  range.setEnd(coupon.firstChild!, 5)
  selection.addRange(range)

  mouse(coupon, 'click', { detail: 1 })
  expect(selection.toString()).toBe('FEIRA')
  doubleClick(coupon, { clientX: 30 })
  expect(selection.toString()).toBe('FEIRA')
  doubleClick(coupon, { shiftKey: true })
  expect(selection.toString()).toBe('FEIRA')

  for (const selector of ['p', 'a code', 'p > code:last-child', 'pre code']) {
    doubleClick(get(selector))
    expect(selection.toString()).toBe('FEIRA')
  }
})

test('can disable the gesture on this device', async () => {
  localStorage.setItem('mexerica.inlineCodeSelection.enabled', 'off')
  await render('Use `FEIRA-2026-SUL`.')

  doubleClick(get('code'))
  expect(window.getSelection()?.isCollapsed).toBe(true)
})

test('only enabled reply bodies handle the gesture', async () => {
  await render('Use `FEIRA-2026-SUL`.', false, false)

  doubleClick(get('code'))
  expect(window.getSelection()?.isCollapsed).toBe(true)
})
