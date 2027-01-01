// What the payment card shows: how much, to whom, from where and what for, each read from the request
// that leaves for the service. What the request does not say is left out, never guessed.
import { words } from '../destinations/handing'

import { amountOf, currencyOf, fromCents, namedCurrency, whole } from './amount'
import { fieldsOf, isBeside, isCents, isKey, TOO_DEEP } from './fields'

import type { Field } from './fields'

/** Why the card asks with a warning, beside what the request leaves out. */
export type PaymentNotice =
  /** It may already have gone out before the Agent stopped. */
  | 'again'
  /** The same payment was asked for in this conversation. */
  | 'repeated'
  /** It is not the one the person approved. */
  | 'changed'

/** A payment as the screens receive it. An absent field is one the request does not say. */
export type PaymentDetails = {
  /** In digits, such as `1250.5`; the request's own text when `asWritten`. */
  amount?: string
  asWritten?: true
  /** The service may count in cents, and the request does not say so. */
  cents?: true
  currency?: string
  to?: string
  /** A name written beside where the money goes, which is not what the money follows. */
  toName?: string
  account?: string
  service?: string
  /** The connector's tool, by its own name. */
  tool?: string
  reason?: string
  /** Whatever else the request carries, by the name it has there. */
  more?: [name: string, value: string][]
  /** The request itself, where the card does not carry it: JSON without secrets. */
  sent?: string
  notice?: PaymentNotice
}

const listed = (text: string) => new Set(text.split(' '))
const PAYS = listed(
  'pay pays payment payments payout payouts remit remittance disburse disbursement pix boleto donate donation',
)
/** They also name what moves no money, so they count only beside an amount. */
const MAY_PAY = listed('transfer transfers wire withdraw withdrawal purchase buy recharge topup')
/** Asks for money, takes it back, or only touches the record of a payment. */
const NOT_PAYING = listed(
  'request requests link links intent intents charge charges refund refunds receive collect sell method methods update cancel settings status setup subscription webhook',
)
/** Services that count money in the smallest part of the currency. */
const COUNTS_CENTS =
  /stripe|square|adyen|pagar\W?me|woovi|openpix|checkout\W?com|razorpay|paystack|gocardless|klarna/iu
const SAYS_CENTS = /^(?:cents?|centavos?|minor(?:[ _-]?units?)?)$/iu
/** More than a card can hold in sight: the common one shows the request whole. */
const MAX_MORE = 8

/** The same number, however each field writes it. */
const inNumber = (field: Field) => {
  const { amount, asWritten } = amountOf(field.value)

  return `${asWritten ? amount : String(Number(amount))}${isCents(field) ? ' cents' : ''}`
}

/** The currencies a field of an amount says by itself. */
const ownCurrencies = (field: Field) =>
  [amountOf(field.value).currency, namedCurrency(field.words)].filter((code) => code !== undefined)

/** Whether two fields are in things that stand side by side, as in two payments of one request. */
function apart(one: Field, other: Field): boolean {
  const [near, far] = [one.path.slice(0, -1), other.path.slice(0, -1)]

  return near.some((name, at) => at < far.length && name !== far[at])
}

const anyPair = (fields: readonly Field[], test: (one: Field, other: Field) => boolean) =>
  fields.some((one, at) => fields.slice(at + 1).some((other) => test(one, other)))

/** Whether it pays more than once, or more than one: no card of a single payment can say it. */
function isSeveral(fields: readonly Field[]): boolean {
  const places = fields.filter(({ role }) => role === 'to' || role === 'place')

  return (
    fields.some(({ role, many }) => many && ['amount', 'to', 'place'].includes(role)) ||
    anyPair(
      fields.filter(({ role }) => role === 'amount'),
      apart,
    ) ||
    anyPair(places, (one, other) => one.path.at(-1) === other.path.at(-1) && apart(one, other))
  )
}

/** The one amount of the request; null when it names several, which no single payment does. */
function amountField(fields: readonly Field[]): Field | undefined | null {
  const amounts = fields.filter(({ role }) => role === 'amount')

  if (amounts.length > 1) {
    const currencies = fields.flatMap((field) =>
      field.role === 'amount'
        ? ownCurrencies(field)
        : field.role === 'currency'
          ? (currencyOf(field.text) ?? [])
          : [],
    )

    if (new Set(amounts.map(inNumber)).size > 1 || new Set(currencies).size > 1) return null
  }
  if (amounts.length > 0) return amounts[0]
  const prices = fields.filter(({ role }) => role === 'price')
  const units = fields.filter(({ role }) => role === 'quantity')

  // A price for each of several is not what will be paid.
  return prices.length === 1 &&
    /\d/u.test(prices[0]!.text) &&
    units.every(({ text }) => text === '1')
    ? prices[0]
    : undefined
}

function money(tool: string, service: string | undefined, fields: readonly Field[], field?: Field) {
  const said = fields.filter(({ role }) => role === 'currency')
  const written = field && amountOf(field.value)
  const codes = new Set(
    [
      ...said.map(({ text }) => currencyOf(text)),
      ...fields.filter((one) => one === field || one.role === 'amount').flatMap(ownCurrencies),
    ].filter((code) => code !== undefined),
  )
  // Two currencies in one request, and nothing says which the amount is in.
  const currency =
    codes.size === 1 && said.every(({ text }) => currencyOf(text)) ? [...codes][0] : undefined

  if (!field || !written) return { used: currency ? said : [], currency }
  const used = [field, ...(currency ? said : [])]

  if (written.asWritten || (written.currency && !currency))
    return { used, currency, amount: field.text, asWritten: true as const }
  const inCents = isCents(field) || fields.some(({ text }) => SAYS_CENTS.test(text))
  const main = inCents ? fromCents(written.amount, currency) : undefined
  const doubt =
    (inCents && !main) ||
    (!inCents &&
      /^\d+$/u.test(written.amount) &&
      !whole(currency) &&
      COUNTS_CENTS.test(`${service ?? ''} ${tool}`))

  return { used, currency, amount: main ?? written.amount, ...(doubt && { cents: true as const }) }
}

function receiver(fields: readonly Field[]) {
  const to = fields.filter((field) => field.role === 'to' && !isBeside(field))
  const key = to.find(isKey) ?? fields.find(({ role }) => role === 'place')
  const name = to.find((field) => !isKey(field))

  return { to: key ?? name, toName: key && name }
}

/**
 * The payment a call makes, or undefined when it makes none, or is not one payment to one place: the
 * common card then shows all of it.
 */
export function paymentDetails(
  tool: string,
  args: unknown,
  service?: string,
): PaymentDetails | undefined {
  const parts = words(tool)
  const has = (names: Set<string>) => parts.some((word) => names.has(word))

  if (has(NOT_PAYING) || !(has(PAYS) || has(MAY_PAY))) return undefined
  const fields = fieldsOf(args)
  const amount = amountField(fields)

  if (amount === null || (!amount && !has(PAYS)) || isSeveral(fields)) return undefined
  const { to, toName } = receiver(fields)
  const charges = fields.some(({ role }) => role === 'payer')

  // Who pays is someone else, and nobody here is paid: it asks for money.
  if (charges && !to) return undefined
  // One that does not fit whole.
  if ([amount, to].some((field) => field?.text.endsWith(TOO_DEEP))) return undefined
  if (fields.some(({ text }) => text === TOO_DEEP)) return undefined
  const { used, ...paid } = money(tool, service, fields, amount)
  const account = fields.find(({ role }) => role === 'from')
  const reason =
    fields.find(({ role }) => role === 'reason') ?? fields.find(({ role }) => role === 'bill')
  const shown = new Set<Field | undefined>([...used, to, toName, account, reason])
  const more = fields
    .filter((field) => !shown.has(field) && field.role !== 'amount')
    .map(({ name, text }): [string, string] => [name, text])

  if (more.length > MAX_MORE) return undefined

  return {
    ...paid,
    ...(to && { to: to.text }),
    ...(toName && { toName: toName.text }),
    ...(account && { account: account.text }),
    ...(service && { service }),
    tool,
    ...(reason && { reason: reason.text }),
    ...(more.length > 0 && { more }),
  }
}
