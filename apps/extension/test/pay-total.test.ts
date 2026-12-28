import { describe, expect, test } from 'bun:test'

import { isPayment } from '../src/background/action-lock'
import { TOTAL_LABELS, clearAmount, finalTotal, namesTotal } from '../src/background/pay-total'

import type { ActionFacts } from '../src/background/action-lock'

describe('the amount of a payment', () => {
  test.each([
    ['Total\nR$ 1.234,56', 'R$1.234,56'],
    ['R$ 100,00', 'R$100,00'],
    ['9000 reais', '9000reais'],
    ['Total £10', '£10'],
    ['Total E£10', null],
    ['Total a partir de R$ 30,00', null],
    ['Total aprox. R$ 30,00', null],
    ['Total R$ 30,00\n+ frete', null],
    ['Total (R$ 30,00)', null],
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
    expect(clearAmount(text, TOTAL_LABELS)).toBe(amount)
  })

  test('comes from the button, the total or both, never from two that differ', () => {
    const total = (text: string) => ({ text, named: true })
    const other = (text: string) => ({ text, named: false })

    expect(finalTotal('Pay R$ 10,00', [])).toBe('R$10,00')
    expect(finalTotal('Pagar e economizar R$ 10,00', [])).toBeNull()
    expect(finalTotal('Pay now', [total('Total R$ 10,00'), total('R$ 10,00')])).toBe('R$10,00')
    expect(finalTotal('Pay R$ 10,00', [total('Total R$ 12,00')])).toBeNull()
    expect(finalTotal('Pay now', [total('Total R$ 10,00'), total('Total 10')])).toBeNull()
    expect(finalTotal('Pay now', [total('')])).toBeNull()
    expect(
      finalTotal('Pay now', [total('R$ 100,00'), other('Total com frete R$ 115,00')]),
    ).toBeNull()
    expect(finalTotal('Pay now', [total('R$ 100,00'), other('Total com frete R$ 100,00')])).toBe(
      'R$100,00',
    )
    expect(finalTotal('Pay now', [])).toBeNull()
    expect(finalTotal('Pay now', [total('R$ 100,00'), other('')])).toBeNull()
  })
})

test('a text names a total only on a line of its own', () => {
  expect(namesTotal('Item R$ 5,00\nTotal: R$ 9,00')).toBe(true)
  expect(namesTotal('TotalR$ 9,00')).toBe(true)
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
  expect(
    isPayment({ kind: 'press', key: 'Enter' }, { ...facts, link: false, activates: false }),
  ).toBe(true)
})
