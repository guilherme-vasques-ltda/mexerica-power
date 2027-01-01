// A payment in the person's words, on its card and in the lists.
import { locale, t } from '../../i18n/index.ts'

import type { Payment } from './payment-field.ts'

const MOST_DECIMALS = 20

/** The whole number, never rounded, with its currency where the request says it. */
export function moneyText(amount: string, currency?: string): string {
  const exact = amount as Intl.StringNumericLiteral
  const decimals = Math.min(amount.split('.')[1]?.length ?? 0, MOST_DECIMALS)
  const plain = () =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: MOST_DECIMALS }).format(exact)

  if (!currency) return plain()
  try {
    const usual =
      new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 0

    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: Math.max(usual, decimals),
    }).format(exact)
  } catch {
    return `${plain()} ${currency}`
  }
}

/** The amount as its card says it, or undefined when the request does not. */
function amountText({ amount, asWritten, cents, currency }: Payment): string | undefined {
  if (!amount) return undefined
  if (asWritten) return amount

  return moneyText(amount, cents ? undefined : currency)
}

/** What it does, in the lists, in the Inbox and on its button. */
export function paymentAction(payment: Payment): string {
  const amount = amountText(payment)

  return amount ? t('Pay {amount}', { amount }) : t('Make a payment')
}

export function paymentTitle(payment: Payment, name?: string): string {
  const amount = amountText(payment)

  if (!name) return paymentAction(payment)

  return amount
    ? t('{name} wants to pay {amount}', { name, amount })
    : t('{name} wants to make a payment', { name })
}

type Fact = [name: string, value: string]

/** Whether the card shows the currency apart: its amount does not carry it. */
const currencyApart = ({ amount, asWritten, cents, currency }: Payment) =>
  Boolean(amount ? (asWritten ?? cents ?? !currency) : currency)

export const currencyFacts = (payment: Payment): Fact[] =>
  currencyApart(payment)
    ? [[t('Currency|payment'), payment.currency ?? t('Not given|currency')]]
    : []

export const amountFacts = (payment: Payment): [Fact, ...Fact[]] => [
  [t('Amount|payment'), amountText(payment) ?? t('Not given|payment')],
  ...currencyFacts(payment),
]

/** The amount and its currency on one line, where there is room for little. */
export function amountLine(payment: Payment): Fact {
  const [[name, amount], ...currency] = amountFacts(payment)

  return [name, [amount, ...currency.map(([label, value]) => `(${label}: ${value})`)].join(' ')]
}

export const receiverFact = ({ to, toName }: Payment): Fact => [
  t('Who receives it|payment'),
  to && toName
    ? t('{recipient} (name in the request: {name})', { recipient: to, name: toName })
    : (to ?? t('Not given|payment')),
]

const missesCurrency = ({ amount, asWritten, currency }: Payment) =>
  Boolean(amount && !currency && !asWritten)

/** What is missing and what is in doubt, each asked before the buttons. */
export function paymentWarnings(payment: Payment): string[] {
  const { amount, currency, cents, notice, to } = payment
  const asked = {
    again: () => t('The Agent may already have done this before it stopped. Do it again?'),
    repeated: () => t('The same payment was already requested in this conversation. Pay again?'),
    changed: () => t('This request changed after your OK. Pay with these details?'),
  }
  const missing = !amount
    ? to
      ? t('The request does not say the amount. Pay anyway?')
      : t('The request does not say the amount or who receives it. Pay anyway?')
    : missesCurrency(payment)
      ? to
        ? t('The request does not say the currency. Pay anyway?')
        : t('The request does not say the currency or who receives it. Pay anyway?')
      : !to && t('The request does not say who receives it. Pay anyway?')

  return [
    notice && asked[notice](),
    missing,
    cents &&
      amount &&
      t('The amount may be in cents: {number} may mean {amount}. Pay anyway?', {
        number: moneyText(amount),
        amount: moneyText((Number(amount) / 100).toFixed(2), currency),
      }),
  ].filter((text) => typeof text === 'string')
}

/** The button says what its press does, and so never looks like an ordinary yes when there is a doubt. */
export function payLabel(payment: Payment): string {
  if (payment.notice === 'again' || payment.notice === 'repeated') return t('Pay again')
  if (!payment.amount || !payment.to || missesCurrency(payment) || payment.cents)
    return t('Pay anyway')

  return paymentAction(payment)
}
