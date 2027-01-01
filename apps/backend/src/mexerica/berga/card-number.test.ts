import { expect, test } from 'bun:test'

import { withoutCardNumbers } from './card-number'
import { shownCall } from './sent-line'

// Numbers the card networks publish for tests.
const CARDS = [
  '4111111111111111',
  '4111 1111 1111 1111',
  '4111-1111-1111-1111',
  '4111.1111.1111.1111',
  '5555555555554444',
  '2223003122003222',
  '378282246310005',
  '3782 822463 10005',
  '30569309025904',
  '3056 930902 5904',
  '6011111111111117',
  '3530111333300000',
]

test.each(CARDS)('%s is hidden alone, in a text and after other digits', (card) => {
  const last = card.replace(/\D/gu, '').slice(-4)

  expect(withoutCardNumbers(card)).toBe(`•••• ${last}`)
  expect(withoutCardNumbers(`Pay 2 with ${card}, 12/28.`)).toBe(`Pay 2 with •••• ${last}, 12/28.`)
  expect(withoutCardNumbers(`order 1234 ${card}`)).toBe(`order 1234 •••• ${last}`)
})

test.each([
  '4111111111111112',
  '2026000000004512',
  '+5511987654321',
  '+49 1512 3456789',
  '34191.79001 01043.510047 91020.150008 5 84560026000',
  '00020126580014br.gov.bcb.pix',
  '1250.50',
])('%s is not a card and stays', (text) => {
  expect(withoutCardNumbers(text)).toBe(text)
})

test('the card of a repeated call never shows a number, wherever it is written', () => {
  for (const args of [
    { number: '4111111111111111', amount: 10 },
    { number: 4111111111111111, amount: 10 },
    { account: '4111 1111 1111 1111', amount: 10 },
    { notes: `${'x'.repeat(185)} 4111111111111111`, amount: 10 },
    { items: [{ text: 'use 4111-1111-1111-1111' }], amount: 10 },
  ]) {
    const line = shownCall('pay_invoice', args)

    expect(line.replace(/\D/gu, '')).not.toContain('41111')
    expect(line).toContain('"amount":10')
  }
  expect(shownCall('pay_invoice', { number: '4512' })).toContain('4512')
})
