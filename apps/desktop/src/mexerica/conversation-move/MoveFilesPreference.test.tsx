import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { MoveFilesPreference } = await import('./MoveFilesPreference')
const { CARRY_FILES_SETTING_KEY, setCarryFilesSetting } = await import('./preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setCarryFilesSetting(true)
})

test('the Este computador card starts on and saves the local preference', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MoveFilesPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement
  const title = "Bring the conversation's files when moving"
  const phrase =
    'When you move a conversation without a project to another computer, its files go along (up to 500 files or 200 MB).'

  assert.equal(container.querySelector('h2')?.textContent, 'Conversations')
  assert.ok(container.textContent?.includes(title))
  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), title)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(CARRY_FILES_SETTING_KEY), 'off')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(CARRY_FILES_SETTING_KEY), 'on')
  await act(() => root.unmount())
})

test('a computer that already turned it off keeps it off after reload', async () => {
  dom.localStorage.setItem(CARRY_FILES_SETTING_KEY, 'off')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MoveFilesPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement

  assert.equal(control.getAttribute('aria-checked'), 'false')
  await act(() => root.unmount())
})
