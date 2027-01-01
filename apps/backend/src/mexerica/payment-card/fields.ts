// What each field of a payment request says, by the names services give them. Nothing here reads what
// the Agent wrote about the request.
import { ACCOUNT, BUYER, FROM, marksRequest } from '../berga/same-payment'
import { clean, hides, opened, plain, PLACE } from '../berga/sent-line'
import { words } from '../destinations/handing'

const listed = (text: string) => new Set(text.split(' '))
const AMOUNTS = listed(
  'amount amt value valor sum total quantia importe monto montant betrag importo kwota',
)
const PRICES = listed('price preco precio prix cost custo costo')
const NOT_THE_AMOUNT = listed(
  'fee fees tax taxes discount tip shipping type max min limit budget count balance subtotal id',
)
const CENTS = listed('cents cent centavos centavo centimos centimes minor subunits')
const CURRENCIES = listed('currency moeda moneda divisa devise valuta asset coin')
const QUANTITIES = listed('quantity quantidade cantidad qty quant units')
const NAMES = listed('name nome nombre nom holder titular')
/** What only says how the place is written, or in which bank. */
const BESIDE = listed('type kind country bank banco branch city state zip')
const REASONS = listed(
  'description descricao descripcion memo reason motivo purpose concept concepto subject note notes message',
)
const BILLS = listed('invoice fatura factura bill boleto product item plan reference')
const PAYER = /^(?:payer|payor|pagador|debtor|devedor)/u
const PLACE_ALONE = /^(?:email|phone|address|telefone|telefono)$/u
/** Where a receipt or a notice goes is not where the money goes, unless it is the receiver's own. */
const REACHES = /email|phone|address|channel/gu
const CREDITOR = /creditor|credor|clabe/u

export type Role =
  | 'amount'
  | 'price'
  | 'quantity'
  | 'currency'
  | 'from'
  | 'payer'
  | 'to'
  | 'place'
  | 'reason'
  | 'bill'
  | 'other'

export type Field = {
  role: Role
  /** The words of its own name, and the whole way to it as the request writes it. */
  words: string[]
  name: string
  value: string | number
  text: string
  /** It is in a list of several things. */
  many: boolean
  /** It is the name of who receives, never an account or an address. */
  isName: boolean
}

const MAX_DEPTH = 8
const MAX_CHARS = 200
const NAME_CHARS = 60
const SHOWN = new Set(['string', 'number', 'boolean'])
const HIDDEN = '•••'

/** Further down than anyone writes a payment. */
export const TOO_DEEP = '…'

const some = (parts: readonly string[], names: Set<string>) => parts.some((word) => names.has(word))

function roleOf(path: readonly string[], own: readonly string[]): Role {
  const names = path.map(plain)
  const near = path.slice(-2).flatMap((name) => words(name))

  if (some(own, CURRENCIES)) return 'currency'
  if (some(own, QUANTITIES)) return 'quantity'
  const counts = some(own, AMOUNTS) || (some(near, AMOUNTS) && some(own, CENTS))

  if (counts && !some(own, NOT_THE_AMOUNT)) return 'amount'
  if (some(own, PRICES) && !some(own, NOT_THE_AMOUNT)) return 'price'
  if (names.some((name) => PAYER.test(name) || BUYER.has(name))) return 'payer'
  if (names.some((name) => FROM.test(name))) return 'from'
  const receives = (name: string) =>
    CREDITOR.test(name) || ACCOUNT.test(name) || PLACE.test(name.replace(REACHES, ''))

  if (names.some(receives)) return 'to'
  if (PLACE_ALONE.test(names.at(-1) ?? '')) return 'place'

  return some(own, REASONS) ? 'reason' : some(own, BILLS) ? 'bill' : 'other'
}

/** Every field a person may need, in the request's own order, without what only marks the request. */
export function fieldsOf(args: unknown): Field[] {
  const found: Field[] = []
  const add = (path: string[], given: string | number | boolean, many: boolean) => {
    const own = words((path.at(-1) ?? '').normalize('NFD').replace(/\p{M}/gu, ''))
    const said = typeof given !== 'boolean' && given !== HIDDEN && given !== TOO_DEEP

    found.push({
      role: said ? roleOf(path, own) : 'other',
      words: own,
      name: String(clean(path.join(' ').replace(/[_-]+/gu, ' '), NAME_CHARS)),
      value: typeof given === 'number' ? given : String(given),
      text: String(clean(typeof given === 'number' ? given : String(given), MAX_CHARS)),
      many,
      isName: some(own, NAMES),
    })
  }
  const visit = (raw: unknown, path: string[], many: boolean, depth: number) => {
    const value = opened(raw)

    if (value === null || value === undefined || value === '') return
    if (depth > MAX_DEPTH) {
      add(path, TOO_DEEP, many)

      return
    }
    if (Array.isArray(value)) {
      const several = value.length > 1 && value.some((one) => typeof opened(one) === 'object')

      for (const one of value as unknown[]) visit(one, path, many || several, depth + 1)
    } else if (typeof value === 'object') {
      for (const [field, one] of Object.entries(value))
        // That something secret goes along is said; what it is, never.
        if (hides(field)) add([...path, field], HIDDEN, many)
        else if (!marksRequest(plain(field))) visit(one, [...path, field], many, depth + 1)
    } else if (path.length > 0 && SHOWN.has(typeof value)) {
      add(path, value as string | number | boolean, many)
    }
  }

  visit(args, [], false, 0)

  return found
}

export const isCents = ({ words: own }: Field) => some(own, CENTS)

/** Whether a field of who receives says something else about it than where the money goes. */
export const isBeside = ({ words: own }: Field) => some(own, BESIDE)

/** An address, an account or a code, which the money follows whatever the name beside it says. */
export const isKey = ({ text, words: own, isName }: Field) =>
  !isName &&
  (/@|\d{4,}|^0x/u.test(text) ||
    own.some((word) => /^(?:id|key|chave|clave|iban|pix|account|conta|cuenta|clabe)$/u.test(word)))
