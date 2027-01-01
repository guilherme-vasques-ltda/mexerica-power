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

const state = { enabled: true, checking: false, scanning: false, engines: [] }
const calls: string[] = []

Reflect.set(dom, 'api', {
  mexericaEngineUpdates: () => Promise.resolve(state),
  onMexericaEngineUpdates: () => () => {},
  mexericaEngineUpdatesEnable: (enabled: boolean) => {
    calls.push(`enable:${String(enabled)}`)

    return Promise.resolve({ ...state, enabled })
  },
})

const { AutoUpdatesRow } = await import('./AutoUpdatesRow')
const { createRoot } = await import('react-dom/client')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('one line with the switch, on by default, and no list of programs', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(AutoUpdatesRow))
    await settle()
  })
  const toggle = container.querySelector('[role="switch"]')

  assert.ok(container.textContent.includes('Keep these programs up to date by themselves'))
  assert.equal(toggle?.getAttribute('aria-checked'), 'true')
  assert.equal(container.querySelectorAll('li').length, 0)

  await act(async () => {
    toggle?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
    await settle()
  })
  assert.deepEqual(calls, ['enable:false'])
  assert.equal(toggle?.getAttribute('aria-checked'), 'false')
  root.unmount()
})

test('the programs Homebrew keeps are named, with no promise to update them', async () => {
  const { setEngineUpdates } = await import('../engine-updates/use-engine-updates')
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(AutoUpdatesRow))
    await settle()
    setEngineUpdates({ ...state, homebrew: ['Codex', 'Claude Code'] })
  })
  assert.match(container.textContent, /In Homebrew's folder: Codex and Claude Code\./u)
  root.unmount()
})
