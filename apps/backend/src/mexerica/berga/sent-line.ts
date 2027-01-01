// What the card of a call done again shows: how much and to whom first, then the call, without secrets.
import { redactSecretsSync } from '@/lib/secrets/scan'

import { SHOWN_COMMAND_CHARS } from '../command-guard/refusals'
import { parsedJson } from '../outside-signals/tool-result'

import { withoutCardNumbers } from './card-number'

const SHOWN_CHARS = 200
const SHOWN_ITEMS = 3
const NAME_CHARS = 120
const MAX_DEPTH = 12
/** What leads the line: few enough to never fill it. */
const LEAD = { money: 5, place: 3 }
const LEAD_CHARS = 80
/** What may come before the words of a card: they have to stay in sight. */
const BEFORE_CHARS = 120

const SECRET =
  'secret passw passphrase senha token apikey accesskey privatekey authorization credential cookie bearer signature jwt cvv cvc securitycode creditcard cardnumber'.split(
    ' ',
  )
const SECRET_WHOLE = new Set(['card', 'pwd', 'pass', 'pin', 'otp', 'auth'])

export const MONEY =
  /amount|amt|price|preco|precio|prix|total|cost|custo|value|valor|monto|montant|importe|quantia|cents|currency|moeda|quant|qty|budget/u
export const PLACE =
  /^to$|destin|recipient|receiver|recebedor|payee|benefic|favorecid|vendor|supplier|merchant|seller|fornecedor|proveedor|iban|pix|account|email|phone|address|channel/u

export const plain = (field: string) =>
  field
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z\d]/gu, '')

export function hides(field: string) {
  const name = plain(field)

  return SECRET_WHOLE.has(name) || SECRET.some((word) => name.includes(word))
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** Without what makes a screen show text in another order than the one that goes out. */
const inReadingOrder = (text: string) => text.replace(/\p{Bidi_Control}/gu, '')

/** Hidden before it is cut, since half a secret is still part of one. */
export function clean(value: unknown, max: number): unknown {
  if (typeof value === 'string')
    return cut(withoutCardNumbers(redactSecretsSync(inReadingOrder(value))), max)
  if (typeof value !== 'number') return value
  const hidden = withoutCardNumbers(String(value))

  return hidden === String(value) ? value : hidden
}

/** What a field holds, also when it travels as text. */
export const opened = (value: unknown) =>
  typeof value === 'string' ? (parsedJson(value) ?? value) : value
const size = (value: unknown) => JSON.stringify(value)?.length ?? 0

type Leaf = { name: string; text: string; depth: number; kind: keyof typeof LEAD }

/** The amounts and the addresses in a call, the outermost first. */
function leads(args: unknown): Leaf[] {
  const found: Leaf[] = []
  const visit = (raw: unknown, name: string, kind: Leaf['kind'] | undefined, depth: number) => {
    const value = opened(raw)

    if (depth > MAX_DEPTH || value === null || value === undefined || value === '') return
    if (Array.isArray(value)) for (const one of value) visit(one, name, kind, depth + 1)
    else if (typeof value === 'object')
      for (const [field, one] of Object.entries(value)) {
        if (hides(field)) continue
        const word = plain(field)

        visit(one, field, MONEY.test(word) ? 'money' : PLACE.test(word) ? 'place' : kind, depth + 1)
      }
    else if (kind) {
      found.push({
        name: cut(name, LEAD_CHARS),
        text: JSON.stringify(clean(value, LEAD_CHARS)),
        depth,
        kind,
      })
    }
  }

  visit(args, '', undefined, 0)
  const first = (kind: Leaf['kind']) =>
    found
      .filter((leaf) => leaf.kind === kind)
      .toSorted((a, b) => a.depth - b.depth)
      .slice(0, LEAD[kind])

  return [...first('money'), ...first('place')]
}

/** The whole call, the short fields first, so that a long one never hides them. */
export function body(args: unknown) {
  return JSON.stringify(opened(args) ?? {}, (key, raw: unknown) => {
    if (hides(key)) return '•••'
    const value = opened(raw)

    if (Array.isArray(value))
      return value.length > SHOWN_ITEMS
        ? [...(value as unknown[]).slice(0, SHOWN_ITEMS), `+${String(value.length - SHOWN_ITEMS)}`]
        : value
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).toSorted(([, a], [, b]) => size(a) - size(b)))

    return clean(value, SHOWN_CHARS)
  })
}

/** The card's own `words`, when given, come right after how much and to whom. */
export function shownCall(tool: string, args: unknown, words?: string): string {
  const found = leads(args)
  const lead = (['money', 'place'] as const)
    .map((kind) =>
      cut(
        found
          .filter((leaf) => leaf.kind === kind)
          .map(({ name, text }) => `${JSON.stringify(name)}:${text}`)
          .join(' '),
        words ? BEFORE_CHARS : SHOWN_COMMAND_CHARS,
      ),
    )
    .filter(Boolean)
    .join(' ')
  const line = [lead, words, `${cut(tool, NAME_CHARS)} ${body(args)}`].filter(Boolean).join(' · ')

  // Names of fields and of the tool come from outside too, and would turn what follows them.
  return cut(inReadingOrder(line), SHOWN_COMMAND_CHARS)
}
