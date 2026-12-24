import { describe, expect, test } from 'bun:test'

import { isPayment } from '../src/background/action-lock'
import { clearAmount, finalTotal, namesTotal } from '../src/background/pay-total'

import type { ActionFacts } from '../src/background/action-lock'

describe('the amount of a payment', () => {
  test.each([
    ['Total\nR$ 1.234,56', 'R$1.234,56'],
    ['Pay R$ 100,00', 'R$100,00'],
    ['9000 reais', '9000reais'],
    ['$10.00 USD', '$10.00USD'],
    ['Итого 500 ₽', '500₽'],
    ['Total 10', null],
    ['Total $10', null],
    ['Total 10 pesos', null],
    ['Total ¥1000', null],
    ['Total AR$ 10', null],
    ['Total CA$10', null],
    ['Total R$ 10 mil', null],
    ['Total R$ 30/month', null],
    ['Total ~R$ 30', null],
    ['Total R$ 10 (US$ 2)', null],
    ['12x R$ 10,00', null],
    ['R$ 10 USD', null],
    ['Total', null],
  ])('%s', (text, amount) => {
    expect(clearAmount(text)).toBe(amount)
  })

  test('comes from the button, the total or both, never from two that differ', () => {
    expect(finalTotal('Pay R$ 10,00', [])).toBe('R$10,00')
    expect(finalTotal('Pay now', ['Total R$ 10,00', 'Total: R$ 10,00'])).toBe('R$10,00')
    expect(finalTotal('Pay R$ 10,00', ['Total R$ 12,00'])).toBeNull()
    expect(finalTotal('Pay now', ['Total R$ 10,00', 'Total 10'])).toBeNull()
    expect(finalTotal('Pay now', [])).toBeNull()
  })
})

test('a text names a total only on a line of its own', () => {
  expect(namesTotal('Item R$ 5,00\nTotal: R$ 9,00')).toBe(true)
  expect(namesTotal('Subtotal R$ 5,00\nTotal control of your day')).toBe(false)
})

test('a payment site keeps its links and fields out of what needs a total', () => {
  const facts: ActionFacts = {
    url: 'https://www.paypal.com/',
    label: 'Help',
    link: true,
    activates: true,
    unseen: false,
    passwordForm: false,
    nestedPassword: false,
    cardForm: false,
  }

  expect(isPayment({ kind: 'click' }, facts)).toBe(false)
  expect(isPayment({ kind: 'fill' }, { ...facts, link: false })).toBe(false)
  expect(isPayment({ kind: 'click' }, { ...facts, link: false, label: 'Confirm' })).toBe(true)
  expect(isPayment({ kind: 'click' }, { ...facts, label: 'Pay now' })).toBe(true)
})
