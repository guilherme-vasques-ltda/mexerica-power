// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { BotStartIntro } = await import('./BotStartIntro')

const noop = () => null
const titles = (html: string) =>
  [...html.matchAll(/<button[^>]*>.*?<span[^>]*>(?:<svg.*?<\/svg>)?(.*?)<\/span>/g)].map(
    (m) => m[1],
  )

test('the four ways to start are cards, the first one creating from scratch', () => {
  const html = renderToStaticMarkup(
    createElement(BotStartIntro, {
      onCreate: noop,
      onTemplate: noop,
      onImport: noop,
      onExternal: noop,
    }),
  )

  assert.deepEqual(titles(html), [
    'Create from scratch',
    'Start from a template',
    'Import from Grok Bot',
    'Connect external Bot',
  ])
  assert.ok(html.includes('Create a Bot'))
  assert.ok(!html.includes('New Bot'), 'the page title is not the same words as the top bar')
})

test('without external Bots the card to connect one is left out', () => {
  const html = renderToStaticMarkup(
    createElement(BotStartIntro, { onCreate: noop, onTemplate: noop, onImport: noop }),
  )

  assert.deepEqual(titles(html), [
    'Create from scratch',
    'Start from a template',
    'Import from Grok Bot',
  ])
})

test('each card runs its own action', async () => {
  const { Window } = await import('happy-dom')
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const ran: string[] = []

  try {
    await act(() =>
      root.render(
        createElement(BotStartIntro, {
          onCreate: () => ran.push('create'),
          onTemplate: () => ran.push('template'),
          onImport: () => ran.push('import'),
          onExternal: () => ran.push('external'),
        }),
      ),
    )
    for (const button of container.querySelectorAll('button')) await act(() => button.click())
    assert.deepEqual(ran, ['create', 'template', 'import', 'external'])
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
