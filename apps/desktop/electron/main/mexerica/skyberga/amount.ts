// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'

/** What the bar can show of a target. */
export const forBar = (to: string | null | undefined) => (isBarDestination(to) ? to.trim() : null)

const NUMBER = String.raw`\p{Nd}+(?:[.,\u00a0\u202f]\p{Nd}+)*`
/** Only real currencies: a postal code may also follow three capital letters. */
const CODE =
  '(?:USD|EUR|BRL|GBP|ARS|MXN|CLP|COP|PEN|UYU|PYG|JPY|CNY|TWD|KRW|INR|BDT|PKR|IDR|THB|PLN|RUB|UAH|CAD|AUD|NZD|CHF|HKD|SGD)'
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{Nd}])(?:\\p{Lu}{0,3}\\p{Sc}|${CODE})\\s?${NUMBER}|${NUMBER}\\s?(?:\\p{Sc}|${CODE}(?!\\p{L}))`,
  'gu',
)

/** Every amount of money in a text: "R$ 48,00", "USD 20", "9 €". */
export const amountsIn = (text: string): string[] => text.match(AMOUNT) ?? []

/** How much a button says it pays, as in "Pay $50": the question already says that it pays. */
export function amountIn(label: string) {
  const [amount] = amountsIn(label)

  if (amount) return forBar(amount)

  return /\p{Nd}/u.test(label) ? forBar(label.trim().replace(/^\S+\s+/u, '')) : null
}

/** What says that an amount is the whole of it, and not a part, a saving or the shipping. */
const TOTAL = new Set(
  (
    'total|total a pagar|total do pedido|total da compra|valor total|total geral|total del pedido|' +
    'importe total|total general|order total|grand total|total due|amount due|total à payer|' +
    'montant total|totale|totale ordine|gesamt|gesamtbetrag|gesamtsumme|razem|do zapłaty|итого|' +
    'к оплате|разом|до сплати|합계|총액|合計|总计|合计|總計|ยอดรวม|कुल|মোট|کل'
  ).split('|'),
)

/** How much a text says the total is, when it says just that: "Total: R$ 80,00". */
export function totalIn(text: string) {
  const [amount, another] = amountsIn(text)

  if (!amount || another) return null
  const rest = text.replace(amount, ' ').replace(/[\s:：]+/gu, ' ')

  return TOTAL.has(rest.trim().toLowerCase()) ? amount : null
}

/** Whether a window shows a total, in one text or with the amount beside it. */
export const showsTotal = (texts: readonly string[]) =>
  texts.some((text) => totalIn(text)) ||
  (texts.some((text) =>
    TOTAL.has(
      text
        .replace(/[\s:：]+/gu, ' ')
        .trim()
        .toLowerCase(),
    ),
  ) &&
    texts.some((text) => amountsIn(text).length > 0))

const PARTS =
  'sem juros|parcel|econom|descont|subtotal|frete|entrega|save|saving|discount|shipping|instal|ahorr|' +
  'descuent|envío|cuota|livraison|remise|versand|rabatt'

/** Whether a card speaks of an instalment, a saving or the shipping, which is not what is paid now. */
export const isPart = (text: string) =>
  /\p{Nd}\s*x(?!\p{L})/iu.test(text) || new RegExp(PARTS, 'iu').test(text)
