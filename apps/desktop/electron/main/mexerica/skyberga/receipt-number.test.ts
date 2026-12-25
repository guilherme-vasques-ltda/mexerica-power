// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { redactKeepingReceipt } from './receipt-number.ts'

test('a receipt number reaches the Bot when the words before it say what it is', () => {
  for (const text of [
    'Protocolo 482134907715',
    'Número do pedido: 20261223-0047',
    'Order number: 482134907715',
    'Receipt 482134907715 received',
    'Auftragsnummer 482134907715',
    'Номер заказа 482134907715',
    '注文番号 482134907715',
  ])
    assert.equal(redactKeepingReceipt(text), text.normalize('NFKC'))
  assert.equal(redactKeepingReceipt('482134907715', 'Protocolo'), '482134907715')
})

test('cards, documents, phones, codes and secrets stay covered, also beside those words', () => {
  for (const [text, before] of [
    ['482134907715'],
    ['482134907715', 'Phone'],
    ['Order 4111111111111111'],
    ['Pedido 529.982.247-25'],
    ['Pedido +5511900000000'],
    ['Senha do pedido 482134907715'],
    ['Order confirmation code 482134907715'],
    ['Border 482134907715'],
    ['Pedido de Ana Souza, telefone 11900000000'],
    ['Pedido de Ana, teléfono 482134907715'],
    ['Bestellung, Telefon 482134907715'],
    ['Contraseña del pedido 482134907715'],
    ['Pedido con tarjeta 482134907715'],
    ['11900000000', 'Pedido'],
    ['Pedido tel. 11900000000'],
    ['5511900000000', 'Pedido'],
    ['1190000-0000', 'Order'],
  ] as const) {
    const digits = /\d[\d.-]+/.exec(text)![0]

    assert.ok(!redactKeepingReceipt(text, before).includes(digits), text)
  }
  assert.ok(!redactKeepingReceipt('Pedido 482134907715 ana@example.test').includes('ana@'))
})
