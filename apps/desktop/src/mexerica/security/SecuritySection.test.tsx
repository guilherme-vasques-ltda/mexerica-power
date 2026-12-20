import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// Run with: cd apps/desktop && bun test src/mexerica/security/SecuritySection.test.tsx
// Fictional person, sign-in methods and passkey.

await import('../../i18n')
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Mfa = {
  enabled: boolean
  enabledAt: string | null
  recoveryCodesRemaining: number
  passkeys?: { id: string; name: string; createdAt: string }[]
}

let mfa: Mfa | 'old server' = {
  enabled: false,
  enabledAt: null,
  recoveryCodesRemaining: 0,
  passkeys: [],
}
const calls: string[] = []

Object.assign(dom, {
  api: {
    mexericaAccountSocialLinks: async () => ({
      providers: [
        { provider: 'google', name: 'Google', linked: true },
        { provider: 'apple', name: 'Apple', linked: false },
      ],
      unlink: true,
    }),
    atlasGoogleLinkStatus: async () => ({ available: true, linked: true }),
    atlasGetMfaStatus: async () => {
      if (mfa === 'old server')
        throw new Error(
          `__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: 'route_not_found' })}`,
        )

      return mfa
    },
    atlasStartMfaSetup: async () => {
      calls.push('setup')

      return {
        secret: 'AAAABBBBCCCCDDDD',
        otpauthUrl: 'otpauth://totp/Example:ana?secret=AAAABBBBCCCCDDDD',
      }
    },
  },
})

const { SecuritySection } = await import('./SecuritySection')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })

async function render() {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)

  await act(async () => {
    root.render(
      createElement(SecuritySection, { email: 'ana@example.com', onSignOut: () => undefined }),
    )
  })
  await settle()

  return { host, root, text: () => host.textContent ?? '' }
}

const buttons = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('button')).map((b) => b.textContent ?? '')

test('the screen is Security, with sign-in methods, two-step verification and passkeys', async () => {
  const { host, root, text } = await render()

  for (const words of [
    'Security',
    'How you confirm it’s you when you sign in',
    'Sign-in methods',
    'Email code',
    'ana@example.com',
    'Two-step verification',
    'Authenticator app',
    'Recovery codes',
    'Available once two-step verification is on',
    'Passkeys',
    'No passkeys',
  ])
    assert.ok(text().includes(words), words)
  assert.ok(buttons(host as never).includes('Connect'), 'Apple, not connected, can be connected')
  assert.ok(host.querySelector('[aria-label="More for Google"]'), 'Google, connected, has its menu')
  assert.ok(!buttons(host as never).includes('Add a passkey'), 'no passkey before two-step is on')
  const toggle = host.querySelector('[role="switch"]') as unknown as HTMLButtonElement

  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  await act(async () => {
    toggle.click()
  })
  await settle()
  assert.deepEqual(calls, ['setup'])
  assert.ok(text().includes('1. Scan this with an authenticator app'))
  root.unmount()
})

test('with two-step verification on, codes left and passkeys show, and one can be added', async () => {
  mfa = {
    enabled: true,
    enabledAt: '2026-11-02T12:00:00.000Z',
    recoveryCodesRemaining: 8,
    passkeys: [{ id: 'p1', name: 'MacBook', createdAt: '2026-11-03T12:00:00.000Z' }],
  }
  const { host, root, text } = await render()

  assert.ok(text().includes('8 recovery codes left'))
  assert.ok(text().includes('MacBook'))
  assert.ok(buttons(host as never).includes('Add a passkey'))
  assert.ok(buttons(host as never).includes('New recovery codes'))
  assert.equal(host.querySelector('[role="switch"]')?.getAttribute('aria-checked'), 'true')
  root.unmount()
})

test('a server without two-step verification says so and offers no passkeys', async () => {
  mfa = 'old server'
  const { host, root, text } = await render()

  assert.ok(text().includes('Two-factor authentication isn’t available on this server yet.'))
  assert.ok(!text().includes('Passkeys'))
  assert.equal(host.querySelector('[role="switch"]'), null)
  root.unmount()
})
