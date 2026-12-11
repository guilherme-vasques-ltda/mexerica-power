import assert from 'node:assert/strict'

import { test } from 'bun:test'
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

const state = {
  enabled: true,
  checking: false,
  engines: [
    {
      provider: 'opencode',
      name: 'OpenCode',
      version: '2.5.1',
      status: 'unsupported',
    },
    { provider: 'codex', name: 'Codex', version: '0.160.0', status: 'failed' },
  ],
}
const calls: string[] = []

Reflect.set(dom, 'api', {
  mexericaEngineUpdates: () => Promise.resolve(state),
  onMexericaEngineUpdates: () => () => {},
  mexericaEngineUpdatesEnable: (enabled: boolean) => {
    calls.push(`enable:${String(enabled)}`)

    return Promise.resolve({ ...state, enabled })
  },
  mexericaEngineUpdatesRetry: (provider: string) => {
    calls.push(`retry:${provider}`)

    return Promise.resolve(state)
  },
})

const { EngineUpdatesCard } = await import('./EngineUpdatesCard')
const { createRoot } = await import('react-dom/client')

const click = (element: Element | undefined) =>
  act(async () => {
    element?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

test('each engine shows its version and last update, and a failed one offers Try again', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(createElement(EngineUpdatesCard))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const text = container.textContent
    const rows = [...container.querySelectorAll('li')].map((row) => row.textContent)

    assert.match(
      rows[0] ?? '',
      /OpenCode.*v2\.5\.1.*OpenCode 2 does not work with Mexerica yet\. Go back to version 1\./,
    )
    assert.match(rows[1] ?? '', /Codex.*v0\.160\.0.*Could not update Codex.*Try again/)
    assert.doesNotMatch(text, /Nuphos/)
    const buttons = [...container.querySelectorAll('button')]

    await click(buttons.find((b) => b.textContent === 'Try again') as unknown as Element)
    await click(container.querySelector('[role="switch"]') as unknown as Element)
    assert.deepEqual(calls, ['retry:codex', 'enable:false'])
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
