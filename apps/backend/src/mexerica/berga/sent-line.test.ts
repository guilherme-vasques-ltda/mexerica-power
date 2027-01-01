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

const TURNS = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067]
  .concat(0x2068, 0x2069)
  .map((code) => String.fromCodePoint(code))

test.each(TURNS)('nothing turns the order the amount and the address are read in', (turn) => {
  const line = shownCall(`pay${turn}_invoice`, {
    [`amount${turn}`]: `${turn}1250.00${turn}`,
    to: `ana${turn}@acme.test`,
    note: `x${turn}y`,
    number: `4111${turn}111111111111`,
  })

  expect(line).not.toMatch(/\p{Bidi_Control}/u)
  expect(line).toStartWith('"amount":"1250.00" "to":"ana@acme.test" · pay_invoice ')
  expect(line).not.toContain('4111111111111111')
})

test('a call written as text is read in order too', () => {
  const turn = String.fromCodePoint(0x202e)

  for (const args of [
    JSON.stringify({ amount: `${turn}001`, to: 'ana@acme.test' }),
    String.raw`{"amount":"\u202e001","to":"ana@acme.test"}`,
  ])
    expect(shownCall('pay_invoice', args)).toStartWith('"amount":"001" "to":"ana@acme.test"')
})
