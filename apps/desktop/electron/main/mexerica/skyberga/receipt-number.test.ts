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

test('order and receipt captions distinguish references from nearby fields', () => {
  const sample = '482134907715'
  const fictionalPhone = '202-555-0142'

  for (const [caption, value] of [
    ['Pedido de teste', sample],
    ['Pedido de teste:', sample],
    ['Order contact:', sample],
    ['Pedido contato:', sample],
    ['Commande contact:', sample],
    ['Pedido', fictionalPhone],
    ['Receipt no.', fictionalPhone],
    ['Pedido', '2025550142'],
    ['Receipt no.', '٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠'],
    ['Número do pedido:', '00.000.000/0000-00'],
  ] as const) {
    assert.equal(redactKeepingReceipt(`${caption} ${value}`).includes(value), false, caption)
    assert.equal(redactKeepingReceipt(value, caption).includes(value), false, caption)
  }
  for (const caption of [
    'Número do pedido:',
    'Receipt no.',
    'N° de commande:',
    'Auftragsnummer',
    '番号 注文番号',
    '订单编号：',
  ]) {
    assert.equal(redactKeepingReceipt(`${caption} ${sample}`).includes(sample), true, caption)
    assert.equal(redactKeepingReceipt(sample, caption).includes(sample), false, caption)
  }
})

test('a separate line names a long reference only with a protocol caption', () => {
  const sample = '482134907715'

  assert.equal(redactKeepingReceipt(`Número do pedido:\n${sample}`).includes(sample), false)
  assert.equal(redactKeepingReceipt(`Protocolo:\r\n${sample}`).includes(sample), true)
  assert.equal(
    redactKeepingReceipt(`Resultado\nNúmero do pedido: ${sample}`).includes(sample),
    true,
  )
})

test('inline captions name the reference in multiple languages', () => {
  const sample = '48213490771'

  for (const caption of [
    '订单号',
    '回执号',
    '受理号',
    'Order ID ',
    'Your order is ',
    'Protocolo: ',
    'Comprovante de pagamento: ',
    'Recibo de pago: ',
    'Bestellnr. ',
    'Auftragsnr. ',
    'Ordine n. ',
    'Ricevuta n. ',
    'ऑर्डर नंबर: ',
    'অর্ডার নম্বর: ',
    '주문번호 ',
  ]) {
    assert.equal(redactKeepingReceipt(caption + sample).includes(sample), true, caption)
  }
  assert.equal(redactKeepingReceipt('Protocolo: 4821349077'), 'Protocolo: 4821349077')
})

test('a short number under a separate caption stays covered', () => {
  const sample = '2025550142'

  for (const caption of ['Order ID:', 'Número do pedido:', '订单号', 'Protocolo:']) {
    assert.equal(redactKeepingReceipt(sample, caption), '[redacted]', caption)
    assert.equal(redactKeepingReceipt('1' + sample, caption), '[redacted]', caption)
  }
})

test('familiar order captions and their year-and-sequence references are preserved', () => {
  for (const text of [
    'Número do pedido: 2026-0047',
    'Número do pedido: 2026-1047',
    'Protocolo 2026-0123',
    'Protocolo 2026-1234',
    'Pedidos 4821349',
    'Order confirmed: 4821349',
    'Pedido realizado: 4821349',
    'Order number is 4821349',
    'Seu pedido é 4821349',
  ])
    assert.equal(redactKeepingReceipt(text), text)
})

test('a year-shaped number still needs an unmistakable caption on the same line', () => {
  for (const sample of ['2026-0047', '2026-1047']) {
    assert.equal(redactKeepingReceipt(`Pedido ${sample}`).includes(sample), false)
    assert.equal(redactKeepingReceipt(`Pedido realizado: ${sample}`).includes(sample), false)
    assert.equal(redactKeepingReceipt(sample, 'Número do pedido:'), '[redacted]')
    assert.equal(redactKeepingReceipt(sample, 'Protocolo'), '[redacted]')
    assert.equal(redactKeepingReceipt(`Número do pedido:\n${sample}`).includes(sample), false)
    assert.equal(redactKeepingReceipt(`Protocolo:\n${sample}`).includes(sample), false)
  }
  assert.equal(redactKeepingReceipt('Número do pedido: 2026-0000').includes('2026-0000'), false)
  assert.equal(redactKeepingReceipt('Protocolo 2026.0123').includes('2026.0123'), false)
})

test('unmistakable formats stay covered even beside a reference caption', () => {
  for (const [kind, value] of [
    ['local phone', '555-0142'],
    ['postal code', '00000-000'],
    ['date', '2027-01-02'],
    ['document without separators', ['00000001', '0000', '55'].join('')],
  ] as const) {
    assert.equal(redactKeepingReceipt(`Order number: ${value}`).includes(value), false, kind)
  }
})
