// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const writes: unknown[] = []

mock.module('../../api', () => ({
  api: {
    authUpdateProfile: async (input: unknown) => {
      writes.push(input)

      return input
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => assert.fail('unexpected save error') },
}))
mock.module('../../mexerica/legal-consent/LegalConsentAccountCard', () => ({
  LegalConsentAccountCard: () => null,
}))
mock.module('./AvatarPicker', () => ({ AvatarPicker: () => null }))
mock.module('./useAdminName', () => ({ useAdminName: () => '' }))
const { ProfileSection } = await import('./ProfileSection')
const { createRoot } = await import('react-dom/client')

test('profile explains the username format and saves trimmed values without restricting the display name to ASCII', async () => {
  const area = dom.document.createElement('div')

  dom.document.body.append(area)
  const root = createRoot(area as unknown as HTMLElement)
  const change = (index: number, value: string) =>
    act(async () => {
      const field = area.querySelectorAll('input')[index]

      assert.ok(field)
      Reflect.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(
        field,
        value,
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  const user = { id: 'u1', email: 'ana@pomar.example', name: 'Ana', username: 'ana' }

  try {
    await act(async () =>
      root.render(
        createElement(ProfileSection, { user, onUserUpdated: () => {}, onSignOut: () => {} }),
      ),
    )
    const submit = area.querySelector('button[type=submit]') as unknown as HTMLButtonElement

    assert.match(area.textContent, /1–40.*ana_silva/)
    await change(0, '  Ána Silva  ')
    for (const invalid of ['ana.silva', 'á', 'a'.repeat(41), '  ']) {
      await change(1, invalid)
      assert.equal(submit.disabled, true, invalid)
    }
    await change(1, 'a'.repeat(40))
    assert.equal(submit.disabled, false)
    await change(1, '  ana_silva  ')
    await act(async () => submit.click())
    assert.deepEqual(writes, [{ name: 'Ána Silva', username: 'ana_silva', avatarURL: '' }])
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
  }
})
