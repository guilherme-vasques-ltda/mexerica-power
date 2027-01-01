// Whether a call asks for a payment already asked for. Two requests for one payment differ in what
// only marks the request: a key against repetition, its own id, when it was made.
import { MONEY, opened, PLACE, plain } from './sent-line'

/** One payment as it is kept: no amount, name or address, only what tells them apart. */
export type Payment = {
  /** All of it, but what only marks the request. */
  all: string
  /** Each field that makes it this payment: its kind, its name and what it says. */
  says: string[]
}

const listed = (text: string) => text.split(' ')
const AGAINST_REPETITION = /idempot|dedup|nonce|timestamp/u
/** Before the name of an id: `x-request-id`, `clientRequestId`. */
const WHOSE = /^(?:x|api|http|client|external)+/u
const REQUEST = new Set(
  listed(
    'requestid requestkey requestuuid requesttoken correlationid traceid traceparent spanid callid toolcallid attemptid attempt attempts retry retries retrycount now ts',
  ),
)
const TIME = /^(.+?)(?:at|on|datetime|date|time)$/u
const MADE = new Set(
  listed('request requested call called sent submitted client created generated'),
)
/** Where the money comes from. It is not where it goes, though it may be an account or an address. */
const FROM = /(?:^(?:from|source|payer|debit|sender|card))|paymentmethod|wallet/u
/** What is being paid, in the person's words or the bill's own number, in which currency and how many. */
const WHAT = listed(
  'description descricao descripcion memo subject title reason purpose concept invoice bill boleto barcode order sku product ticker symbol currency moeda quant qty',
)
const WHAT_WHOLE = new Set(listed('note notes message item items plan planid'))

const MAX_FIELDS = 50
const MARK_CHARS = 16
const MAX_DEPTH = 12

/** In the order they are kept: without the first two nothing shows that two payments are alike. */
const KINDS = ['money', 'place', 'what'] as const

type Kind = (typeof KINDS)[number]

/** A field that only tells one request from another. */
const marksRequest = (name: string) =>
  AGAINST_REPETITION.test(name) ||
  name === 'clienttoken' ||
  REQUEST.has(name.replace(WHOSE, '')) ||
  MADE.has(TIME.exec(name)?.[1] ?? '')

function kindOf(name: string): Kind | undefined {
  if (FROM.test(name) || WHAT_WHOLE.has(name) || WHAT.some((word) => name.includes(word)))
    return 'what'

  return MONEY.test(name) ? 'money' : PLACE.test(name) ? 'place' : undefined
}

/** 50, "50" and "50,00" are one amount; "001" and "1" may be two accounts. */
function said(value: unknown, kind: Kind | undefined) {
  const text = String(value).trim()

  if (!kind) return text
  const number = text.replace(/^(\d+),(\d{1,2})$/u, '$1.$2')

  if (kind === 'money' && /^\d+(?:\.\d+)?$/u.test(number)) return String(Number(number))

  return text.toLowerCase().replace(/\s+/gu, kind === 'place' ? '' : ' ')
}

export function paymentOf(args: unknown, hashed: (value: unknown) => string): Payment {
  const all: [string, string][] = []
  const says: { kind: Kind; mark: string }[] = []
  const mark = (value: string) => hashed(value).slice(0, MARK_CHARS)
  const visit = (raw: unknown, path: string, kind: Kind | undefined, depth: number) => {
    const value = opened(raw)

    if (value === null || value === undefined || value === '') return
    if (typeof value === 'object' && depth < MAX_DEPTH) {
      for (const [field, one] of Object.entries(value)) {
        const name = plain(field)

        if (marksRequest(name)) continue
        visit(one, `${path}.${field}`, kindOf(name) ?? kind, depth + 1)
      }

      return
    }
    const text = typeof value === 'object' ? JSON.stringify(value) : said(value, kind)

    all.push([path, text])
    if (kind) says.push({ kind, mark: `${kind} ${mark(path)} ${mark(text)}` })
  }

  visit(args, '', undefined, 0)

  return {
    all: hashed(all.toSorted(([a], [b]) => (a < b ? -1 : 1))),
    says: KINDS.flatMap((kind) => says.filter((one) => one.kind === kind))
      .slice(0, MAX_FIELDS)
      .map((one) => one.mark),
  }
}

/**
 * The same, or the same amount to the same place with nothing that says it is another payment: a
 * field nobody knows, or one only one of them has, leaves it in doubt, and then the person decides.
 */
export function samePayment(before: Payment, next: Payment): boolean {
  if (before.all === next.all) return true
  const told = new Map(
    before.says.map((one) => {
      const end = one.lastIndexOf(' ')

      return [one.slice(0, end), one.slice(end)]
    }),
  )
  const shared = new Set<string>()

  for (const one of next.says) {
    const end = one.lastIndexOf(' ')
    const earlier = told.get(one.slice(0, end))

    if (earlier === undefined) continue
    if (earlier !== one.slice(end)) return false
    shared.add(one.slice(0, one.indexOf(' ')))
  }

  return shared.has('money') && shared.has('place')
}
