import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { installFailureReason, setupErrorText } from './setupErrors'

import type { RuntimeLogin } from '../../views/settings/useRuntimeLogin'
import type { RuntimeInstance } from '../../types/runtime'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SetupSteps } = await import('../../views/settings/SetupSteps')
const { createRoot } = await import('react-dom/client')

const instance = {
  id: 'local_u_mac_claude-code',
  provider: 'claude-code',
  label: 'Claude Code',
  kind: 'local',
  status: 'active',
  local: { deviceId: 'mac', ownerUserId: 'u', deviceLabel: 'Notebook-de-Teste', online: true },
} as unknown as RuntimeInstance
const hostSaid = 'Installing CLIs is turned off here'
const installFailed = `Couldn't install Claude Code on this runtime's computer: ${hostSaid}`

test('the server’s install failure is told apart, and its not-installed note is translated', () => {
  assert.equal(installFailureReason(installFailed), hostSaid)
  assert.equal(installFailureReason('Sign-in was cancelled.'), undefined)
  assert.equal(installFailureReason(undefined), undefined)
  const missing = setupErrorText(
    "Claude Code isn't installed on this runtime's computer. Update Nuphos there so it can install Claude Code, then try again.",
    'Claude Code',
  )

  assert.doesNotMatch(missing ?? '', /Nuphos/u)
  assert.match(missing ?? '', /Claude Code/u)
  assert.equal(setupErrorText('Other', 'Claude Code'), 'Other')
})

test('a failed install fails the install step, not the sign-in after a check', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const state = {
    login: { attemptId: 'a', state: 'failed', error: installFailed, expiresAt: '' },
    error: null,
    failed: true,
    awaiting: false,
    reachable: true,
  } as unknown as RuntimeLogin

  await act(() => root.render(createElement(SetupSteps, { instance, state, children: null })))
  const text = container.textContent ?? ''

  assert.match(text, /installer stopped/u)
  assert.doesNotMatch(text, /Claude Code installed/u)
  assert.match(text, /The installer exited before Claude Code was ready/u)
  assert.match(text, new RegExp(hostSaid, 'u'))
  assert.doesNotMatch(text, /Couldn't install/u)
  await act(() => root.unmount())
})
