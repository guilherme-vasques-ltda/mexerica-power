import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

const switched: string[] = []

void mock.module('../i18n', () => ({
  LOCALES: [
    { code: 'en', name: 'English' },
    { code: 'pt-BR', name: 'Português (Brasil)' },
    { code: 'es', name: 'Español' },
    { code: 'fr', name: 'Français' },
    { code: 'ja', name: '日本語' },
  ],
  locale: 'en',
  setLocale: (code: string) => switched.push(code),
  t: (s: string) => s,
}))

const { LoginLanguageMenu } = await import('./LoginLanguageMenu')
const { createRoot } = await import('react-dom/client')

test('shows quick language pills at top of login and switches locale on click', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => root.render(createElement(LoginLanguageMenu)))

  const text = host.textContent ?? ''

  assert.match(text, /Português \(BR\)/)
  assert.match(text, /English/)
  assert.match(text, /Español/)
  assert.match(text, /\+2/)

  const ptBtn = [...host.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === 'Português (BR)',
  ) as unknown as HTMLButtonElement | undefined

  assert.ok(ptBtn)
  await act(async () => ptBtn.click())
  assert.deepEqual(switched, ['pt-BR'])

  await act(async () => root.unmount())
})
