import assert from 'node:assert/strict'
import { test } from 'node:test'

import { confirmReason, focusFacts, readFocus } from './confirm-policy.ts'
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

test('a button or a link that finishes a purchase asks, on any site and in every app', () => {
  for (const role of ['AXButton', 'AXMenuItem', 'Button', 'button'])
    for (const label of ['Comprar agora', 'Confirmar e pagar', 'Pay $10', 'Transferir', '立即支付'])
      assert.equal(confirmReason({ role, label }), 'payment', role + ' ' + label)
  for (const role of ['AXLink', 'Hyperlink', 'AXStaticText', 'AXImage']) {
    assert.equal(confirmReason({ role, label: 'Pay now' }), 'payment', role)
    assert.equal(confirmReason({ role, label: 'Why users pay for news' }), null, role)
  }
  for (const label of [
    'Send',
    'Payments',
    'Transferir arquivo',
    'Buyer guide',
    'Company',
    'Enviar',
  ])
    assert.equal(confirmReason({ role: 'AXButton', label }), null, label)
  assert.equal(
    confirmReason({ role: 'AXButton', label: ['Comprar', undefined, 'Comprar'] }),
    'payment',
  )
  // Writing about it is not paying.
  assert.equal(confirmReason({ role: 'AXTextField', label: 'Pay to' }), null)
  assert.equal(confirmReason({ role: 'AXWindow', label: 'Pagar' }), null)
})

test('the focused control is read as an AX role and its names, or not at all', () => {
  assert.deepEqual(focusFacts({ focus: 'control', role: 'AXSecureTextField' }), {
    role: 'AXSecureTextField',
  })
  assert.deepEqual(
    focusFacts({ focus: 'control', role: 'AXTextField', label: 'Card number', title: '' }),
    { role: 'AXTextField', label: 'Card number' },
  )
  assert.deepEqual(focusFacts({ focus: 'none', role: 'AXWindow', title: 'Notes' }), {
    role: 'AXWindow',
    title: 'Notes',
  })
  for (const value of [
    null,
    [],
    'AXTextField',
    {},
    { role: 'AXTextField' },
    { focus: 'error', code: -25204 },
    { focus: 'error', role: 'AXTextField' },
    { focus: 'maybe', role: 'AXTextField' },
    { focus: 'control', role: 'textbox' },
    { focus: 'control', role: 'AXTextField', label: 4 },
    { focus: 'control', role: 'AXTextField', title: 'x'.repeat(1025) },
    { focus: 'control', role: 'AXTextField', value: 'secret' },
  ])
    assert.equal(focusFacts(value), null, JSON.stringify(value))
  for (const output of ['', 'ok', '{"focus":"none"', '{"focus":"error","code":-25211}'])
    assert.equal(readFocus(output), null, output)
})

test('compound controls use the same labels as ordinary buttons', () => {
  for (const role of ['AXMenuButton', 'AXPopUpButton', 'AXSplitButton', 'Split Button']) {
    assert.equal(confirmReason({ role, label: 'Resumo — Concluir compra' }), 'payment', role)
    assert.equal(confirmReason({ role, label: 'Ver detalhes' }), null, role)
  }
  assert.equal(confirmReason({ role: 'AXStaticText', label: 'Saiba como concluir compra' }), null)
})
