import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ComputerPreferences } from '../../../shared/mexerica/computer-use'

const dom = new Window()
let saved: ComputerPreferences = { avoidBrowsers: false, askEachApp: false, phoneResume: true }
const set = mock(async (next: Partial<ComputerPreferences>) => {
  saved = { ...saved, ...next }

  return saved
})

for (const [key, value] of Object.entries({
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
Object.defineProperty(dom, 'api', {
  configurable: true,
  value: {
    mexericaComputerPreferences: async () => saved,
    mexericaSetComputerPreferences: set,
  },
})
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
mock.module('../../components/ui/toast', () => ({ toast: { apiError: mock() } }))

const { ComputerFreedomCard } = await import('./ComputerFreedomCard')

test('the three switches show what this computer keeps and change it here (MEP-1241)', async () => {
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(<ComputerFreedomCard />)
    await Promise.resolve()
  })
  const switches = () => [...container.querySelectorAll('[role="switch"]')]

  assert.match(container.textContent ?? '', /Keep Agents out of browsers/)
  assert.deepEqual(
    switches().map((item) => item.getAttribute('aria-checked')),
    ['false', 'false', 'true'],
  )
  await act(async () => {
    ;(switches()[0] as unknown as HTMLElement).click()
    await Promise.resolve()
  })
  assert.deepEqual(set.mock.calls[0], [{ avoidBrowsers: true }])
  assert.equal(switches()[0]?.getAttribute('aria-checked'), 'true')
  await act(() => root.unmount())
})
