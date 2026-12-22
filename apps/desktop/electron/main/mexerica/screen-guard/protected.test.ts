import assert from 'node:assert/strict'
import test from 'node:test'

import { isProtectedSurface, isProtectedWindowName, PROTECTED_WINDOW_NAMES } from './protected.ts'

const surface = (overrides: Record<string, unknown> = {}) => ({
  appPid: 42,
  bundleId: 'com.apple.TextEdit',
  appName: 'TextEdit',
  windowTitle: 'Notes',
  ...overrides,
})

test('payment, bank and password-manager windows are protected by name', () => {
  for (const name of ['PayPal Checkout', 'Nubank', '1Password', 'Bitwarden', 'Banco do Brasil'])
    assert.equal(isProtectedWindowName(name), true, name)
  for (const name of ['', '   ', 'Notes', 'Visual Studio Code'])
    assert.equal(isProtectedWindowName(name), false, name)
})

test('a protected name matches inside a longer word', () => {
  assert.equal(isProtectedWindowName('KeePassXC'), true)
})

test('apps the person protected count by name', () => {
  assert.equal(isProtectedWindowName('Diário', [...PROTECTED_WINDOW_NAMES, 'Diário']), true)
  assert.equal(isProtectedWindowName('Secret App', ['secret app']), true)
  assert.equal(isProtectedWindowName('Other', ['secret app']), false)
})

test('isProtectedSurface refuses payment, password-manager and own apps', () => {
  assert.equal(isProtectedSurface(surface({ bundleId: 'com.nu', appName: 'Nubank' })), true)
  assert.equal(isProtectedSurface(surface({ bundleId: 'com.paypal', appName: 'PayPal' })), true)
  assert.equal(isProtectedSurface(surface({ appName: '1Password' })), true)
  assert.equal(
    isProtectedSurface(surface({ bundleId: 'computer.mexerica.desktop', appName: 'Mexerica' })),
    true,
  )
  assert.equal(
    isProtectedSurface(
      surface({ bundleId: 'com.apple.Safari', appName: 'Safari', windowTitle: 'Nubank — conta' }),
    ),
    true,
  )
  assert.equal(isProtectedSurface(surface()), false)
})

test('isProtectedSurface refuses apps the person protected, by bundle', () => {
  assert.equal(
    isProtectedSurface(surface(), [{ bundleId: 'com.apple.TextEdit', name: 'TextEdit' }]),
    true,
  )
})
