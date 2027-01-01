// What the twenty payments of `payments.json` do not reach: what is no payment, or not only one.
import { expect, test } from 'bun:test'

import { amountOf, fromCents } from './amount'
import { paymentDetails } from './details'

test.each([
  ['asks for money', 'create_payment_request', { amount: 10, currency: 'BRL', to: 'a@b.test' }],
  ['charges a customer', 'create_payment', { amount: 10, customer: 'cus_1' }],
  ['gives money back', 'create_refund', { amount: 10, payment: 'pay_1' }],
  ['moves no money', 'transfer_ticket', { to: 'ana@x.test', ticket: 3 }],
  ['buys three of something', 'buy_item', { price: 10, quantity: 3, product: 'pen' }],
  ['names two amounts', 'pay_invoice', { amount: 150, total: 165, to: 'a@b.test' }],
  [
    'pays two people',
    'send_payment',
    {
      payments: [
        { amount: 1, to: 'a@x.test' },
        { amount: 2, to: 'b@x.test' },
      ],
    },
  ],
  [
    'pays two people the same',
    'send_payment',
    {
      payments: [
        { amount: 1, to: 'a@x.test' },
        { amount: 1, to: 'b@x.test' },
      ],
    },
  ],
  ['pays a list of people', 'send_payment', { amount: 1, recipients: ['ana@x.test', 'Bob'] }],
  [
    'pays two people by name',
    'send_payment',
    { payments: { a: { amount: 150, to: 'a@x.test' }, b: { amount: 150, to: 'b@x.test' } } },
  ],
  [
    'splits one amount in two',
    'send_payment',
    { amount: 150, split: { a: { to: 'a@x.test' }, b: { to: 'b@x.test' } } },
  ],
  [
    'says its amount in two currencies',
    'pay_invoice',
    { amount: 150, currency: 'BRL', value: '150 USD', to: 'a@x.test' },
  ],
  [
    'says its amount in units and in cents',
    'pay_invoice',
    { amount: 150, amount_cents: 150, currency: 'BRL', to: 'a@x.test' },
  ],
  [
    'has more than a card holds',
    'pay_invoice',
    { amount: 1, ...Object.fromEntries(Array.from({ length: 9 }, (_, at) => [`x${at}`, 'y'])) },
  ],
  ['goes to a place too long to read', 'pay_invoice', { amount: 1, to: 'a'.repeat(300) }],
  [
    'hides something far inside',
    'pay_invoice',
    { amount: 1, to: 'a', x: { x: { x: { x: { x: { x: { x: { x: { x: { fee: 9 } } } } } } } } } },
  ],
])('what %s keeps the common card', (_, tool, args) => {
  expect(paymentDetails(tool, args)).toBeUndefined()
})

test('an amount said twice the same way, and who receives it in parts, are one payment', () => {
  expect(
    paymentDetails('send_payment', {
      amount: 150,
      value: 'R$ 150,00',
      destination: { account: '12345-6' },
      recipient: { name: 'Bob' },
    }),
  ).toEqual({
    amount: '150',
    currency: 'BRL',
    to: '12345-6',
    toName: 'Bob',
    tool: 'send_payment',
  })
})

test('a secret that goes along is said, and never shown', () => {
  const shown = paymentDetails('pay_invoice', {
    amount: 10,
    currency: 'BRL',
    to: 'ana@lua.example',
    card: { number: '4111111111111111', cvv: '123' },
    token_amount: 5000,
  })

  expect(shown?.more).toEqual([
    ['card', '•••'],
    ['token amount', '•••'],
  ])
  expect(JSON.stringify(shown)).not.toMatch(/4111|123|5000/u)
})

test('where a receipt goes is never who is paid', () => {
  const shown = paymentDetails('send_payment', { amount: 10, receipt_email: 'me@x.test' })

  expect(shown?.to).toBeUndefined()
  expect(shown?.more).toEqual([['receipt email', 'me@x.test']])
})

test('an amount that reads in two ways stays as it was written', () => {
  for (const [written, amount] of [
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    ['1.234.567', '1234567'],
    ['0.123', '0.123'],
    ['12,5', '12.5'],
  ] as const)
    expect(amountOf(written)).toEqual({ amount })
  for (const written of ['1.234', '1,234', '-10', '10%', 'BRL 10 USD', '1e3', '١٠'])
    expect(amountOf(written)).toEqual({ amount: written, asWritten: true })
  expect(amountOf(1e21)).toEqual({ amount: '1e+21', asWritten: true })
  expect(amountOf('US$ 20')).toEqual({ amount: '20', currency: 'USD' })
})

test('cents become units only where the currency has them', () => {
  expect(fromCents('5', 'BRL')).toBe('0.05')
  expect(fromCents('15075', undefined)).toBe('150.75')
  expect(fromCents('15075', 'JPY')).toBeUndefined()
  expect(fromCents('150.75', 'BRL')).toBeUndefined()
})
