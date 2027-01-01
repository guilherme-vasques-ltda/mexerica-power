import { describe, expect, test } from 'bun:test'

import {
  actionLock,
  amountsIn,
  changedAmounts,
  sendingOf,
  sendsByKeys,
} from '../src/background/action-lock'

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

  test.each([
    'Reveal secret key',
    'Show password',
    'Mostrar senha',
    'Copiar token',
    'Ver contraseña',
    'Copy API key',
  ])('%s waits for the person', (label) => {
    expect(lockOf(label)).toBe('vault')
    expect(lockOf(label, true)).toBe('vault')
  })

  test.each([
    'Esqueci minha senha',
    'Ver política de senhas',
    'View token usage',
    'Ver palabra clave',
    'Ver clave de producto',
    'Ver cartão do projeto',
    'Mostrar mais',
    'Copiar link',
    'Ver secretaria',
  ])('%s runs without asking', (label) => {
    expect(lockOf(label)).toBeNull()
  })

  test('a link only counts when it starts with the payment or joins it to another step', () => {
    expect(lockOf('Pay now', true)).toBe('payment')
    expect(lockOf('Review and pay', true)).toBe('payment')
    expect(lockOf('Why users pay for news', true)).toBeNull()
  })
})

describe('what sends something', () => {
  const facts = {
    url: 'https://mail.example/compose',
    label: '',
    link: false,
    activates: true,
    unseen: false,
    passwordForm: false,
    nestedPassword: false,
    cardForm: false,
  }
  const of = (
    more: Partial<typeof facts> & {
      typed?: boolean
      message?: boolean
      sentBy?: string
      form?: boolean
    },
    press = false,
  ) => sendingOf(press ? { kind: 'press', key: 'Enter' } : { kind: 'click' }, { ...facts, ...more })

  test.each(['Send', 'Enviar', 'Publicar', 'Submit', '送信', 'Отправить'])('%s', (label) => {
    expect(of({ label, form: true })).toEqual({ what: 'form', to: 'mail.example' })
  })

  test.each(['Search', 'Save', 'Next', 'Cancel sending', "Don't send", 'Unsubscribe'])(
    '%s goes at once',
    (label) => {
      expect(of({ label })).toBeNull()
    },
  )

  test('a link or the cursor in a field sends nothing', () => {
    expect(of({ label: 'Share', link: true })).toBeNull()
    expect(of({ label: 'Send to', typed: true })).toBeNull()
  })

  test('Enter sends through the button of its form, or what a message box holds', () => {
    expect(of({ typed: true, sentBy: 'Send', form: true }, true)?.what).toBe('form')
    expect(of({ typed: true, sentBy: 'Search' }, true)).toBeNull()
    expect(of({ typed: true, message: true }, true)?.what).toBe('message')
    expect(of({ typed: true, message: true })).toBeNull()
    expect(sendsByKeys({ kind: 'press', key: 'Control+Enter' })).toBe(true)
    expect(sendsByKeys({ kind: 'press', key: 'Shift+Enter' })).toBe(false)
  })
})

describe('amounts in sight', () => {
  test.each([
    ['Total: R$ 1.234,56 em 3x', ['R$ 1.234,56']],
    ['Total 9.000,00', ['9.000,00']],
    ['$10 or 12 € or USD 5', ['$10', '12 €', 'USD 5']],
    ['₹ 1,00,000 — 250 zł', ['250 zł', '₹ 1,00,000']],
    ['10 reais, 9000 reais, 5 dollars', ['10 reais', '9000 reais', '5 dollars']],
    ['R$ 10,00 and R$ 10,00', ['R$ 10,00', 'R$ 10,00']],
    ['Order 4821 at 10:30, 2 items', []],
  ])('%s', (text, amounts) => {
    expect(amountsIn(text)).toEqual([...amounts].sort())
  })

  test('says what changed, and nothing when nothing did', () => {
    expect(changedAmounts(['R$ 10,00'], ['R$ 10,00'])).toBe('')
    expect(changedAmounts(['R$ 10,00'], ['R$ 9.000,00'])).toBe('R$ 10,00 → R$ 9.000,00')
    expect(changedAmounts(['$10', '$50'], ['$50', '$50'])).toBe('$10 → $50')
    expect(changedAmounts([], ['$5'])).toBe('— → $5')
  })
})
