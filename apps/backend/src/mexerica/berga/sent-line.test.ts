import { expect, test } from 'bun:test'

import { shownCall } from './sent-line'

const many = Object.fromEntries(
  Array.from({ length: 120 }, (_, index) => [`option_${String(index)}`, 'x']),
)
const CALLS: [string, unknown][] = [
  ['after many short fields', { ...many, amount: 1250.5, to: 'ana@acme.test' }],
  ['inside another field', { ...many, payment: { ...many, amount: 1250.5, to: 'ana@acme.test' } }],
  ['far down a list', { items: ['a', 'b', 'c', 'd', { amount: 1250.5, to: 'ana@acme.test' }] }],
  [
    'in a call written as text',
    JSON.stringify({ ...many, amount: 1250.5, recipient: 'ana@acme.test' }),
  ],
  [
    'as an amount with its currency',
    { ...many, amount: { currency: 'BRL', value: 1250.5 }, to: 'ana@acme.test' },
  ],
  ['in Portuguese', { ...many, valor: 1250.5, email: 'ana@acme.test' }],
]

test.each(CALLS)('the amount and the address are in sight %s', (_, args) => {
  const line = shownCall('pay_invoice', args)

  expect(line.slice(0, 200)).toContain('1250.5')
  expect(line.slice(0, 200)).toContain('ana@acme.test')
  expect(line).toContain('pay_invoice')
  expect(line.length).toBeLessThanOrEqual(1000)
})

test('the outermost amount leads, and the many inside never push it or the tool out', () => {
  const items = Array.from({ length: 50 }, (_, index) => ({ price: index, email: 'x'.repeat(300) }))
  const line = shownCall(`pay_${'invoice_'.repeat(200)}`, { items, total: 990 })

  expect(line).toStartWith('"total":990')
  expect(line).toContain('pay_invoice')
})

test('what is secret stays out of the lead too', () => {
  const line = shownCall('pay_invoice', {
    amount: 10,
    card: { value: 'AAA', email: 'BBB' },
    account_token: 'CCC',
    address: 'https://acme.test/pay?token=DDDDDDDDDDDD',
  })

  expect(line).not.toMatch(/AAA|BBB|CCC|DDDD/u)
  expect(shownCall('create_row', { row: 1 })).toBe('create_row {"row":1}')
})
