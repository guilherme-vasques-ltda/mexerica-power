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

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const { MultiRepoPreference } = await import('./MultiRepoPreference')
const { BotFixPreference } = await import('./BotFixPreference')
const { setMultiRepoEnabled, readMultiRepoEnabled, MULTI_REPO_KEY } =
  await import('../project-workspaces/multi-repo-preference')
const { createRoot } = await import('react-dom/client')

const phrase =
  'Lets a new isolated copy include several repositories when the project folder has more than one.'

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setMultiRepoEnabled(true)
})

test('the multi-repository switch starts on and saves the local preference', async () => {
  dom.localStorage.clear()
  assert.equal(readMultiRepoEnabled(), true)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MultiRepoPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement

  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), phrase)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(MULTI_REPO_KEY), 'off')
  assert.equal(readMultiRepoEnabled(), false)
  await act(() => control.click())
  assert.equal(dom.localStorage.getItem(MULTI_REPO_KEY), 'on')
  await act(() => root.unmount())
})

test('the switch sits in the Isolated copies group next to the Bot fix switch', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BotFixPreference)))
  assert.equal(container.querySelector('legend')?.textContent, 'Isolated copies')
  assert.equal(container.querySelectorAll('fieldset [role="switch"]').length, 2)
  assert.ok(container.querySelector(`[aria-label="${phrase}"]`))
  await act(() => root.unmount())
})
