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
const CLEAR = String.raw`(?:(?<!\p{L})(?:R\$|US\$|BRL|USD|EUR|GBP|JPY|INR|PLN|UAH|RUB|IDR|MXN|ARS|Rp|reais|euros?|rupiah|zł|złotych)(?!\p{L})|(?<!\p{L})£|[€₹₩₽₺₴฿₫₦৳])`
const DIGITS = String.raw`\p{Nd}(?:[\p{Nd}.,'’\u00a0\u202f]*\p{Nd})?`
/** A number read to its end, never only its first digits. */
const WHOLE = String.raw`${DIGITS}(?![.,'’\u00a0\u202f]?\p{Nd})`
const SPACE = String.raw`[ \t\u00a0\u202f]*`
const LINE = new RegExp(
  String.raw`(?<![~≈<>±+\-−]${SPACE})(?:${CLEAR}${SPACE}${WHOLE}|\$?${SPACE}${WHOLE}${SPACE}${CLEAR})(?!${SPACE}[\p{L}%/+×*])`,
  'gu',
)

/** Whole words of a button that say it pays, and nothing else, next to the amount. */
const PAY_BUTTONS = [
  'pay',
  'pay now',
  'confirm payment',
  'confirm and pay',
  'pagar',
  'pagar agora',
  'pagar ahora',
  'confirmar pagamento',
  'confirmar e pagar',
  'confirmar pago',
  'confirmar y pagar',
  'payer',
  'payer maintenant',
  'paga',
  'paga ora',
  'bezahlen',
  'jetzt bezahlen',
  'zapłać',
  'оплатить',
  'оплатити',
  'bayar',
  'bayar sekarang',
  'भुगतान करें',
  'পেমেন্ট করুন',
  'ادائیگی کریں',
  '支払う',
  '결제하기',
  'ชำระเงิน',
  '立即支付',
  '立即付款',
  '確認付款',
]

/** The one amount of a text, with its currency. Null when it has another number or leaves doubt. */
function onlyAmount(text: string): { found: string; amount: string } | null {
  const currencies = new Set(text.match(new RegExp(`${CLEAR}|[$¥]`, 'gu')))
  const [found, ...others] = text.match(LINE) ?? []

  if (!found || others.length || text.match(new RegExp(DIGITS, 'gu'))?.length !== 1) return null
  currencies.delete('$')

  return currencies.size === 1 ? { found, amount: found.replace(/\s+/g, '') } : null
}

/** The same, when the text says nothing else than one of these names: "from" or "+ tax" is a doubt. */
export function clearAmount(text: string, names: readonly string[]): string | null {
  const only = onlyAmount(text)

  if (!only) return null
  const rest = text
    .replace(only.found, ' ')
    .normalize('NFKC')
    .replace(/[\s:;.,|·•]+/gu, ' ')
  const name = rest.trim().toLowerCase()

  return !name || names.includes(name) ? only.amount : null
}

/**
 * A place that speaks of a total, with its amount: empty when it is not right beside the words, so
 * that total is still to come. `named`: with a name of the list, and nothing else.
 */
export type TotalSeen = { text: string; named: boolean }

/** Whether a line of a text names the total. */
export const namesTotal = (text: string): boolean =>
  text.split('\n').some((line) => {
    const name = line
      .replace(new RegExp(CLEAR.replaceAll('(?<!\\p{L})', ''), 'gu'), ' ')
      .replace(/[\p{Nd}\p{P}\p{S}\s]+/gu, ' ')

    return TOTAL_LABELS.includes(name.trim().toLowerCase())
  })

/** What a payment will charge, told by its button or by the total of the page. Null in any doubt. */
export function finalTotal(label: string, totals: readonly TotalSeen[]): string | null {
  const told = [
    ...(/\p{Nd}/u.test(label) ? [clearAmount(label, PAY_BUTTONS)] : []),
    ...totals.filter(({ named }) => named).map(({ text }) => clearAmount(text, TOTAL_LABELS)),
  ]
  const others = totals.filter(({ named }) => !named).map(({ text }) => onlyAmount(text)?.amount)
  const [first] = told

  return first && [...told, ...others].every((amount) => amount === first) ? first : null
}
