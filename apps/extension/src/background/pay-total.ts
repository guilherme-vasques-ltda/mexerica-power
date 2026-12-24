/** Words that name the final amount of a purchase, as a page writes them. A subtotal is not one. */
export const TOTAL_LABELS = [
  'total',
  'grand total',
  'order total',
  'total due',
  'total to pay',
  'total amount',
  'amount due',
  'amount to pay',
  'total geral',
  'total a pagar',
  'total do pedido',
  'total da compra',
  'valor total',
  'valor a pagar',
  'total del pedido',
  'total de la compra',
  'importe total',
  'monto total',
  'total à payer',
  'montant total',
  'total ttc',
  'totale',
  'totale ordine',
  'totale da pagare',
  'gesamt',
  'gesamtsumme',
  'gesamtbetrag',
  'zu zahlen',
  'razem',
  'do zapłaty',
  'итого',
  'к оплате',
  'разом',
  'до сплати',
  'total pembayaran',
  'total bayar',
  'कुल',
  'कुल राशि',
  'মোট',
  'সর্বমোট',
  'کل',
  'کل رقم',
  '合計',
  'お支払い金額',
  '합계',
  '총 결제 금액',
  'ยอดรวม',
  'ยอดชำระ',
  '合计',
  '总计',
  '應付金額',
  '应付金额',
  '總計',
]

/** Currencies that name only one. "$" and "pesos" name several, so they need a code next to them. */
const CLEAR = String.raw`(?:(?<!\p{L})(?:R\$|US\$|BRL|USD|EUR|GBP|JPY|INR|PLN|UAH|RUB|IDR|MXN|ARS|Rp|reais|euros?|rupiah|zł|złotych)(?!\p{L})|[€£₹₩₽₺₴฿₫₦৳])`
const DIGITS = String.raw`\p{Nd}(?:[\p{Nd}.,'’\u00a0\u202f]*\p{Nd})?`
/** A number read to its end, never only its first digits. */
const WHOLE = String.raw`${DIGITS}(?![.,'’\u00a0\u202f]?\p{Nd})`
const SPACE = String.raw`[ \t\u00a0\u202f]*`
const LINE = new RegExp(
  String.raw`(?<![~≈<>±+\-−]${SPACE})(?:${CLEAR}${SPACE}${WHOLE}|\$?${SPACE}${WHOLE}${SPACE}${CLEAR})(?!${SPACE}[\p{L}%/+×*])`,
  'gu',
)

/** The one amount of a text, with its currency. Null when it has another number or leaves doubt. */
export function clearAmount(text: string): string | null {
  const currencies = new Set(text.match(new RegExp(`${CLEAR}|[$¥]`, 'gu')))
  const [found, ...others] = text.match(LINE) ?? []

  if (!found || others.length || text.match(new RegExp(DIGITS, 'gu'))?.length !== 1) return null
  currencies.delete('$')

  return currencies.size === 1 ? found.replace(/\s+/g, '') : null
}

/** Whether a line of a text names the total. */
export const namesTotal = (text: string): boolean =>
  text.split('\n').some((line) => {
    const name = line.replace(new RegExp(CLEAR, 'gu'), ' ').replace(/[\p{Nd}\p{P}\p{S}\s]+/gu, ' ')

    return TOTAL_LABELS.includes(name.trim().toLowerCase())
  })

/** What a payment will charge, told by its button or by the total of the page. Null in any doubt. */
export function finalTotal(label: string, totals: readonly string[]): string | null {
  const told = [...(/\p{Nd}/u.test(label) ? [label] : []), ...totals].map(clearAmount)
  const [first] = told

  return first && told.every((amount) => amount === first) ? first : null
}
