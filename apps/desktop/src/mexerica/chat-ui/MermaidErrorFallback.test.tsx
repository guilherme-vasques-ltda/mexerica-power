import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { MermaidErrorFallback } = await import('./MermaidErrorFallback')
const { useMermaidOptions } = await import('./useMermaidOptions')

test('MermaidErrorFallback renders translated notice and raw chart source without stack trace', () => {
  const html = renderToStaticMarkup(
    createElement(MermaidErrorFallback, {
      chart: 'graph TD\n  A -->',
      error: 'Parse error on line 2\n    at internalStack (/secret/path.js:99:1)',
      retry: () => {
        /* noop */
      },
    }),
  )

  assert.match(html, /Could not render diagram/)
  assert.match(html, /graph TD/)
  assert.doesNotMatch(html, /internalStack/)
  assert.doesNotMatch(html, /\/secret\/path\.js/)
})

test('useMermaidOptions updates config when html.light toggles on documentElement', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }

  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const seen: { darkMode: unknown; securityLevel: unknown }[] = []

  function Probe() {
    const opts = useMermaidOptions()

    seen.push({
      darkMode: opts.config?.themeVariables?.darkMode,
      securityLevel: opts.config?.securityLevel,
    })

    return createElement('div', null, String(opts.config?.themeVariables?.darkMode))
  }

  try {
    await act(() => root.render(createElement(Probe)))
    assert.deepEqual(seen.at(-1), { darkMode: true, securityLevel: 'strict' })

    await act(async () => {
      dom.document.documentElement.classList.add('light')
      await Promise.resolve()
    })
    assert.deepEqual(seen.at(-1), { darkMode: false, securityLevel: 'strict' })

    await act(async () => {
      dom.document.documentElement.classList.remove('light')
      await Promise.resolve()
    })
    assert.deepEqual(seen.at(-1), { darkMode: true, securityLevel: 'strict' })
  } finally {
    act(() => root.unmount())
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
