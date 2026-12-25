// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

const captured: { message: string; panel: unknown }[] = []

mock.module('../../lib/analytics', () => ({
  captureRendererException: (error: Error, props: { panel: unknown }) =>
    captured.push({ message: error.message, panel: props.panel }),
}))

const { PanelErrorBoundary } = await import('./PanelErrorBoundary')
const { SimulatorErrorBoundary } = await import('../mobile-simulator/SimulatorErrorBoundary')
const { createRoot } = await import('react-dom/client')

function Broken(): never {
  throw new Error('boom')
}

test('a docked panel that fails to render reports the error', async () => {
  const logged = console.error

  console.error = () => undefined
  try {
    for (const Boundary of [PanelErrorBoundary, SimulatorErrorBoundary]) {
      const container = dom.document.createElement('div')
      const root = createRoot(container as unknown as HTMLElement)

      await act(() => root.render(createElement(Boundary, null, createElement(Broken))))
      assert.ok(container.querySelector('[role="alert"]'))
      await act(() => root.unmount())
    }
  } finally {
    console.error = logged
  }
  assert.deepEqual(captured, [
    { message: 'boom', panel: 'turn-changes' },
    { message: 'boom', panel: 'mobile-simulator' },
  ])
})
