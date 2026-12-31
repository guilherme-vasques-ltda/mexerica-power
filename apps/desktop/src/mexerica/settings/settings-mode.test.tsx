import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { MoreOptions } = await import('./MoreOptions')
const { OptionsShown } = await import('./settings-mode')
const { SettingsModeSwitch } = await import('./SettingsModeSwitch')

const host = document.createElement('div')

document.body.append(host)
const root = createRoot(host)
const draw = (node: ReactNode) => act(async () => root.render(node))
const click = (text: string) =>
  act(async () => {
    const button = [...host.querySelectorAll('button')].find((item) => item.textContent === text)

    assert.ok(button, text)
    button.click()
  })
const settings = (found: boolean) => (
  <OptionsShown value={found}>
    <SettingsModeSwitch />
    <MoreOptions>
      <p>rare</p>
    </MoreOptions>
  </OptionsShown>
)

afterEach(async () => {
  await draw(null)
  localStorage.clear()
})

test('Simple is the start: rare options wait behind a button', async () => {
  await draw(settings(false))
  assert.ok(!host.textContent.includes('rare'))
  await click('Show more options')
  assert.ok(host.textContent.includes('rare'))
})

test('Complete shows them at once, and Simple hides them again', async () => {
  await draw(settings(false))
  await click('Complete')
  assert.ok(host.textContent.includes('rare'))
  await click('Simple')
  assert.ok(!host.textContent.includes('rare'))
})

test('what the person searched for, and the same options outside Settings, show whole', async () => {
  await draw(settings(true))
  assert.ok(host.textContent.includes('rare'))
  await draw(
    <MoreOptions>
      <p>rare</p>
    </MoreOptions>,
  )
  assert.ok(host.textContent.includes('rare'))
})
