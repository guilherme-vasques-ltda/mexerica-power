import { describe, expect, test } from 'bun:test'

import { actionLock } from '../src/background/action-lock'

const lockOf = (label: string, link = false) =>
  actionLock(
    { kind: 'click' },
    {
      url: 'https://shop.example/',
      label,
      link,
      activates: true,
      unseen: false,
      passwordForm: false,
      nestedPassword: false,
      cardForm: false,
    },
  )

describe('payment buttons', () => {
  test.each([
    'Pay now',
    'Confirm and pay',
    'Confirmar e pagar',
    'Comprar',
    '🔒 Pay $10',
    'Pagar R$ 10,00',
    'Submit payment',
    'Submit order',
    'Transferir',
    'Transferir R$ 50',
    'Enviar Pix',
    'Book now',
    'Zapłać teraz',
    'अभी भुगतान करें',
    '立即支付',
  ])('%s waits for the person', (label) => {
    expect(lockOf(label)).toBe('payment')
  })

  test.each(['Send', 'Payments', 'Transferir arquivo', 'Buyer guide', 'Save', 'Company'])(
    '%s runs without asking',
    (label) => {
      expect(lockOf(label)).toBeNull()
    },
  )

  test('a link only counts when it starts with the payment or joins it to another step', () => {
    expect(lockOf('Pay now', true)).toBe('payment')
    expect(lockOf('Review and pay', true)).toBe('payment')
    expect(lockOf('Why users pay for news', true)).toBeNull()
  })
})
