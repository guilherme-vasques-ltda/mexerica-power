import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode } from 'react'

import type {
  LocalDiagnosticsEvent,
  LocalDiagnosticsState,
} from '../../../shared/types/local-diagnostics-types'

const idle: LocalDiagnosticsState = {
  revision: 0,
  paused: [],
  conflict: null,
  pressure: { thermal: 'nominal', thermalNotice: null, cpu: [] },
}
const subscriptions = new Set<(event: LocalDiagnosticsEvent) => void>()
const initial = Promise.withResolvers<LocalDiagnosticsState>()
let peak = 0

mock.module('../../api', () => ({
  api: {
    localDiagnosticsGetState: () => initial.promise,
    onLocalDiagnosticsEvent: (listener: (event: LocalDiagnosticsEvent) => void) => {
      subscriptions.add(listener)
      peak = Math.max(peak, subscriptions.size)

      return () => subscriptions.delete(listener)
    },
  },
}))

const { LocalDiagnosticsIndicator, LocalPressureNotice } = await import('./LocalPressureNotice')

test('a shared StrictMode subscription keeps the newest event and the indicator can restore dismissed resume controls', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Event: dom.Event,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      <StrictMode>
        <LocalDiagnosticsIndicator />
        <LocalPressureNotice />
      </StrictMode>,
    ),
  )
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find(
      (item) => item.textContent === text || item.getAttribute('aria-label') === text,
    )

  try {
    assert.equal(peak, 1)
    assert.equal(subscriptions.size, 1)
    await act(async () => {
      for (const listener of subscriptions)
        listener({
          type: 'pressure',
          state: {
            ...idle,
            revision: 8,
            pressure: {
              thermal: 'critical',
              thermalNotice: 50,
              cpu: [
                {
                  key: 'cpu',
                  cpu: 130,
                  notice: 40,
                  name: 'node',
                  source: 'terminal',
                  canPause: false,
                  canTerminate: false,
                },
              ],
            },
            paused: [
              {
                processId: 'paused',
                name: 'server',
                source: 'terminal',
                canPause: false,
                canTerminate: true,
              },
            ],
          },
        })
      initial.resolve(idle)
    })
    assert.match(
      container.querySelector('[aria-live="polite"]')?.textContent ?? '',
      /critically hot/,
    )
    assert.match(container.textContent, /130% of one CPU core/)
    assert.ok(button('Resume'))
    await act(() => button('Dismiss')?.click())
    assert.equal(button('Resume'), undefined)
    assert.ok(button('Local diagnostics'))
    await act(() => button('Local diagnostics')?.click())
    assert.ok(button('Resume'))
  } finally {
    await act(() => root.unmount())
  }
  assert.equal(subscriptions.size, 0)
})
