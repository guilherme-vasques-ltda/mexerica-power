// How much a payment is, as its own request says it: never a guess between thousands, decimals and cents.

/** What a request says it pays. `asWritten` when it reads in more than one way. */
export type Amount = { amount: string; asWritten?: true; currency?: string }

const SYMBOLS: Record<string, string> = { r$: 'BRL', us$: 'USD', '€': 'EUR', '£': 'GBP' }
/** The number of a text, with what stands on each side of it. */
const AROUND = /^([^\d.,]*)([\d.,]+)([^\d.,]*)$/u
const MINOR = 2

const codes = new Set(Intl.supportedValuesOf('currency'))

/** A currency as services write it: a code, or the name of a token. */
export function currencyOf(text: string): string | undefined {
  const code = SYMBOLS[text.trim().toLowerCase()] ?? text.trim().toUpperCase()

  return codes.has(code) || /^[A-Z]{3,6}$/u.test(code) ? code : undefined
}

/** The code at the end of a field's name: `amount_brl`. */
export const namedCurrency = (words: readonly string[]) =>
  words.map((word) => word.toUpperCase()).find((word) => codes.has(word))

/** The digits of a number, or undefined when it could be two numbers, such as 1.234. */
function decimalOf(text: string): string | undefined {
  if (/^\d+$/u.test(text) || /^\d+\.\d{1,2}$/u.test(text) || /^(?:0|\d{4,})\.\d+$/u.test(text))
    return text
  if (/^\d+\.\d{4,}$/u.test(text)) return text
  if (/^\d+,\d{1,2}$/u.test(text)) return text.replace(',', '.')
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/u.test(text) || /^\d{1,3}(?:\.\d{3}){2,}$/u.test(text))
    return text.replaceAll('.', '').replace(',', '.')
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/u.test(text) || /^\d{1,3}(?:,\d{3}){2,}$/u.test(text))
    return text.replaceAll(',', '')

  return undefined
}

export function amountOf(value: string | number): Amount {
  const text = String(value).trim()

  if (typeof value === 'number')
    return /^\d+(?:\.\d+)?$/u.test(text) ? { amount: text } : { amount: text, asWritten: true }
  const [, before = '', digits = '', after = ''] = AROUND.exec(text) ?? []
  const mark = `${before}${after}`.trim()
  const decimal = decimalOf(digits)
  const currency = before.trim() && after.trim() ? undefined : currencyOf(mark)

  return decimal && (!mark || currency)
    ? { amount: decimal, ...(currency && { currency }) }
    : { amount: text, asWritten: true }
}

/** How many decimals the currency has; two when nobody says which it is. */
const decimalsOf = (currency: string | undefined) =>
  currency && codes.has(currency)
    ? (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? MINOR)
    : MINOR

/** Whether the currency has no smaller part, so that its number is the same both ways. */
export const whole = (currency: string | undefined) => decimalsOf(currency) === 0

/** An amount its field counts in cents, or undefined when it is not a whole number of them. */
export function fromCents(amount: string, currency: string | undefined): string | undefined {
  if (!/^\d+$/u.test(amount) || decimalsOf(currency) !== MINOR) return undefined
  const digits = amount.padStart(MINOR + 1, '0')

  return `${digits.slice(0, -MINOR).replace(/^0+(?=\d)/u, '')}.${digits.slice(-MINOR)}`
}
