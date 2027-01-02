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

const sent: string[] = []
const verified: string[] = []
let reply: () => void
let refuse: () => void
let mfa = false
const user = { id: 'user' }

mock.module('../api', () => ({
  api: {
    authEmailRequestCode: (address: string) => {
      sent.push(address)

      return new Promise<void>((resolve, reject) => {
        reply = resolve
        refuse = () => reject(new Error('refused'))
      })
    },
    authEmailVerifyCode: async (address: string) => {
      verified.push(address)
      if (mfa) throw new Error('second factor')

      return user
    },
  },
}))
mock.module('../lib/stepUp', () => ({ mfaChallenge: () => 'challenge' }))
mock.module('../hooks/useTheme', () => ({ useTheme: () => ({ resolved: 'light' }) }))
mock.module('../hooks/useTextSwap', () => ({
  useTextSwap: (text: string) => ({ text, ref: null }),
}))
mock.module('../hooks/useErrorShake', () => ({
  useErrorShake: () => ({ ref: { current: null }, shake: () => {}, clear: () => {} }),
}))
mock.module('./useLoginServer', () => ({ useLoginServer: () => ({}) }))
mock.module('../mexerica/brandAssets', () => ({ brandLogo: () => 'fake.png' }))
mock.module('../mexerica/MadeInBrazilFooter', () => ({ MadeInBrazilFooter: () => null }))
mock.module('./LoginApiEndpoint', () => ({
  LoginApiEndpoint: () => null,
  LoginServerMenu: () => null,
}))
mock.module('./LoginAside', () => ({ LoginAside: () => null }))
mock.module('./LoginLanguageMenu', () => ({ LoginLanguageMenu: () => null }))
mock.module('./LoginAccounts', () => ({ LoginAccounts: () => null }))
type LoginButton = {
  onLogin: (value: typeof user) => void
  onMfaRequired: (error: unknown) => void
}
mock.module('./LoginSocialButtons', () => ({
  LoginSocialButtons: ({ onLogin, onMfaRequired }: LoginButton) => (
    <button onClick={() => (mfa ? onMfaRequired(new Error('second factor')) : onLogin(user))}>
      Social
    </button>
  ),
}))
mock.module('./LoginMfaStep', () => ({
  LoginMfaStep: ({ onLogin }: LoginButton) => <button onClick={() => onLogin(user)}>MFA</button>,
}))
mock.module('../lib/motion', () => ({ cssDurationMs: () => 0, prefersReducedMotion: () => true }))
const closed: string[] = []

mock.module('../components/ui/toast', () => ({
  toast: {
    error: () => 'invalid',
    apiError: () => 'failed',
    close: (id: string) => closed.push(id),
  },
}))

const { LoginView } = await import('./LoginView')
const { createRoot } = await import('react-dom/client')

async function mount() {
  const area = dom.document.createElement('div')

  dom.document.body.append(area)
  const root = createRoot(area as unknown as HTMLElement)
  const events: unknown[][] = []

  await act(async () =>
    root.render(
      createElement(LoginView, {
        onLogin: (_user, ...event) => {
          events.push(event)
        },
      }),
    ),
  )
  const click = (label: string) =>
    act(async () => {
      const button = [...area.querySelectorAll('button')].find((b) => b.textContent === label)

      assert.ok(button, label)
      button.click()
    })
  const edit = (selector: string, value: string) =>
    act(async () => {
      const input = area.querySelector(selector)

      assert.ok(input)
      Reflect.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(
        input,
        value,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })

  return { area, click, edit, events, unmount: () => act(() => root.unmount()) }
}

test('an in-flight email is fixed and an abandoned resend cannot replace a new attempt', async () => {
  const ui = await mount()

  try {
    await ui.edit('input[type=email]', 'ana@pomar.example')
    await ui.click('Continue with email')
    assert.ok(ui.area.querySelector('input[type=email]:disabled'))
    await act(async () => reply())
    assert.match(ui.area.querySelector('[data-page-id="2"]')!.textContent, /ana@pomar.example/)
    await ui.click('Resend code')
    const oldReply = reply

    await ui.click('Use a different email')
    await ui.edit('input[type=email]', 'bia@pomar.example')
    await ui.click('Continue with email')
    await act(async () => oldReply())
    assert.ok(ui.area.querySelector('[data-page="1"]'))
    await act(async () => reply())
    assert.deepEqual(sent, ['ana@pomar.example', 'ana@pomar.example', 'bia@pomar.example'])
    await ui.edit('[data-page-id="2"] input', '123456')
    assert.deepEqual(verified, ['bia@pomar.example'])
    assert.deepEqual(ui.events, [['email', false]])
  } finally {
    await ui.unmount()
  }
})

test('trying again takes away the notice of the code that was not sent', async () => {
  const ui = await mount()

  try {
    await ui.edit('input[type=email]', 'ana@pomar.example')
    await ui.click('Continue with email')
    await act(async () => refuse())
    assert.deepEqual(closed, [])
    await ui.click('Continue with email')
    assert.deepEqual(closed, ['failed'])
    await act(async () => reply())
  } finally {
    await ui.unmount()
  }
})

test('the primary method survives a second factor without logging addresses or codes', async () => {
  for (const method of ['email', 'oauth']) {
    const ui = await mount()

    try {
      mfa = true
      if (method === 'email') {
        await ui.edit('input[type=email]', 'ana@pomar.example')
        await ui.click('Continue with email')
        await act(async () => reply())
        await ui.edit('[data-page-id="2"] input', '123456')
      } else await ui.click('Social')
      assert.deepEqual(ui.events, [])
      await ui.click('MFA')
      assert.deepEqual(ui.events, [[method, true]])
    } finally {
      mfa = false
      await ui.unmount()
    }
  }
})

test('a social sign-in without a challenge reports OAuth exactly once', async () => {
  const ui = await mount()

  try {
    await ui.click('Social')
    assert.deepEqual(ui.events, [['oauth', false]])
  } finally {
    await ui.unmount()
  }
})
