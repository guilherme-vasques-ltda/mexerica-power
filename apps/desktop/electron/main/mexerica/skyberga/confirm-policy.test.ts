import assert from 'node:assert/strict'
import { test } from 'node:test'

import { confirmReason, focusFacts } from './confirm-policy.ts'
import { PAYMENT_BUNDLES, PAYMENT_DOMAINS } from './payment-surfaces.ts'

test('an ordinary target needs no yes', () => {
  for (const facts of [
    { role: 'AXButton', label: 'Salvar', appName: 'TextEdit', windowTitle: 'Notas' },
    { role: 'AXButton', label: 'Add', appName: 'Calculator', windowTitle: null },
    { label: 'Search', url: 'https://example.com/paypal.com' },
    { label: 'Buy', url: 'https://notpaypal.com/' },
    { label: 'Open', bundleId: 'com.paypalish.app' },
    { label: 'Copy', appName: 'Finder', windowTitle: 'Compass' },
  ])
    assert.equal(confirmReason(facts), null, JSON.stringify(facts))
})

test('a password field asks, by its role or by its label in any language', () => {
  assert.equal(confirmReason({ role: 'AXSecureTextField', label: '' }), 'password')
  for (const label of [
    'Password',
    'Senha',
    'Contraseña',
    'Mot de passe',
    '密碼',
    'パスワード',
    '비밀번호',
  ])
    assert.equal(confirmReason({ role: 'AXTextField', label }), 'password', label)
})

test('the Vault asks, by the target or the window', () => {
  assert.equal(confirmReason({ label: 'Abrir o Cofre' }), 'vault')
  assert.equal(confirmReason({ label: 'Copy', windowTitle: 'Vault' }), 'vault')
  assert.equal(confirmReason({ label: 'Verification code' }), 'vault')
})

test('a payment asks: card fields, payment names, apps and sites on the closed list', () => {
  for (const label of [
    'Card number',
    'Número do cartão',
    'CVV',
    'CVC',
    'Security code',
    'Validade',
  ])
    assert.equal(confirmReason({ role: 'AXTextField', label }), 'payment', label)
  assert.equal(confirmReason({ label: 'Continuar', appName: 'Mercado Pago' }), 'payment')
  assert.equal(confirmReason({ label: 'Pay', windowTitle: 'PayPal Checkout' }), 'payment')
  assert.equal(confirmReason({ label: 'Pagar', windowTitle: 'PicPay' }), 'payment')
  for (const bundleId of PAYMENT_BUNDLES)
    assert.equal(confirmReason({ label: 'Open', bundleId }), 'payment', bundleId)
  for (const domain of PAYMENT_DOMAINS) {
    assert.equal(confirmReason({ label: 'Go', url: `https://${domain}/` }), 'payment', domain)
    assert.equal(confirmReason({ label: 'Go', url: `https://www.${domain}/x` }), 'payment', domain)
  }
})

test('the focused control is read as an AX role and its names, or not at all', () => {
  assert.deepEqual(focusFacts({ role: 'AXSecureTextField' }), { role: 'AXSecureTextField' })
  assert.deepEqual(focusFacts({ role: 'AXTextField', label: 'Card number', title: '' }), {
    role: 'AXTextField',
    label: 'Card number',
  })
  for (const value of [
    null,
    [],
    'AXTextField',
    {},
    { role: 'textbox' },
    { role: 'AXTextField', label: 4 },
    { role: 'AXTextField', title: 'x'.repeat(1025) },
  ])
    assert.equal(focusFacts(value), null, JSON.stringify(value))
})
