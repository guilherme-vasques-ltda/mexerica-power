// What a call puts out of the person's hands, by the name of its tool and its fields, and whether
// two calls would do the same thing outside.
import { destinationsOf, walk } from '../destinations/addresses'
import { goesOut, handingOf, sendsOut, words } from '../destinations/handing'

const listed = (text: string) => new Set(text.split(' '))
const READS = listed(
  'get list search find fetch read query lookup check validate describe download delete remove cancel',
)
const BUYS = listed(
  'purchase buy sell trade checkout refund refunds donate donation recharge topup',
)
const ORDERS = listed('order orders')
const SUBSCRIBES = listed('subscribe subscription subscriptions')
/** A subscription to news costs nothing. */
const NEWS = listed('webhook webhooks event events topic topics channel channels newsletter')
/** The state of an order is only read. */
const LOOKS = listed('status history track tracking')
const BOOKS = listed('book reserve booking reservation')
/** Time in a calendar costs nothing. */
const MEETS = listed('meeting meetings event events appointment appointments call slot calendar')
/** What turns a draft into the real thing. */
const ENDS = listed(
  'send finalize complete submit confirm approve place execute process convert activate deliver dispatch publish launch release charge capture',
)
const PUBLISHES = listed('publish publishes tweet release deploy launch')
const POSTS = listed('post posts')
const MESSAGES = listed('send message messages mail email emails reply')
const CHANGES = listed('update edit patch modify rename')
/** What makes something new: the very same call again makes it twice. */
const MAKES = listed(
  'create add insert append submit upload comment trigger dispatch book reserve schedule sign write save',
)

export type SentKind = 'pay' | 'publish' | 'event' | 'draft' | 'made' | ReturnType<typeof handingOf>

export type Leaving = { kind: SentKind; to: string[] }

const PHONE_FIELD = /to$|phone|number|recipient|chat|jid|whatsapp/iu
/** The end of a phone number, the same with or without its country. */
const PHONE_DIGITS = 8

function placesOf(tool: string, args: unknown): string[] {
  const phones = new Set<string>()

  walk(args, (text, key) => {
    const digits = text.replace(/\D/gu, '')

    if (PHONE_FIELD.test(key) && /^\+?[\d\s().-]+$/u.test(text) && digits.length >= PHONE_DIGITS)
      phones.add(digits.slice(-PHONE_DIGITS))
  })

  return [...destinationsOf(args, goesOut(tool)), ...phones]
}

function kindOf(tool: string, args: unknown): SentKind | undefined {
  const parts = words(tool)
  const has = (names: Set<string>) => parts.some((word) => names.has(word))
  const sends = sendsOut(tool)

  if (!sends && parts.slice(0, 3).some((word) => READS.has(word))) return undefined
  const handing = sends ? handingOf(tool, args) : undefined

  const after = (first: string, next: string) =>
    parts.some((word, index) => word === first && parts[index + 1] === next)

  if (has(BUYS) || after('top', 'up') || handing === 'pay') return 'pay'
  if (has(PUBLISHES) && !has(MESSAGES)) return 'publish'
  // `post_draft` puts it out; `create_draft_post` does not.
  if (parts.includes('draft') && !has(ENDS) && !after('post', 'draft')) return 'draft'
  if (has(CHANGES) && !parts.includes('send')) return 'made'
  if ((has(ORDERS) || (has(SUBSCRIBES) && !has(NEWS))) && !has(LOOKS)) return 'pay'
  if (has(BOOKS) && !has(MEETS)) return 'pay'
  if (has(POSTS) && !has(MESSAGES)) return 'publish'
  if (parts.some((word) => /^(?:events?|meetings?)$/u.test(word))) return 'event'

  return handing ?? (has(MAKES) ? 'made' : undefined)
}

/** Undefined for a call that only reads, or whose name does not say it does more. */
export function leavingOf(tool: string, args: unknown): Leaving | undefined {
  const kind = kindOf(tool, args)

  return kind && { kind, to: placesOf(tool, args) }
}

type Sent = Leaving & { tool: string; args: string }

/**
 * Whether `next` would do outside what `before` did. The same call always would. Money and what is
 * published always count, since nothing proves the second is another one; a message counts unless
 * both say where they go and none of it is the same.
 */
export function doesAgain(before: Sent, next: Sent): boolean {
  if (before.tool === next.tool && before.args === next.args) return true
  if (before.kind !== next.kind || next.kind === 'made' || next.kind === 'draft') return false
  if (next.kind === 'pay' || next.kind === 'publish') return true
  if (before.to.some((place) => next.to.includes(place))) return true

  return next.kind !== 'event' && (before.to.length === 0 || next.to.length === 0)
}
