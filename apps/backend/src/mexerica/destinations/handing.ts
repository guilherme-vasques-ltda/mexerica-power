// What a call does with an address, by the name of its tool and its fields: send, share, pay, keep
// forwarding, or go on with a reply.
import { walk } from './addresses'

const READS = /^(?:get|list|search|find|fetch|read|query|lookup|check|validate|delete|remove)$/u
const listed = (text: string) => new Set(text.split(' '))
const SENDS = listed(
  'event permission permissions member members attendee attendees guest guests draft message email mail filter rule collaborator collaborators access envelope meeting',
)
/** Verbs that hand something over, wherever they are in the name. */
const HANDS = listed(
  'send sends share shares sharing invite invites forward forwards forwarding reply compose pay transfer post grant',
)
const SHARES = listed(
  'share shares sharing permission permissions member members access grant collaborator collaborators user',
)
/** Money that leaves whoever calls. */
const PAYS = listed(
  'pay payout payouts transfer transfers wire remit remittance disburse disbursement withdraw withdrawal',
)
/** Money that leaves or comes in: only the fields say which. */
const PAYS_OR_CHARGES = listed('payment payments charge charges pix')
/** Always a request to be paid. */
const BILLS = listed('invoice invoices boleto cobranca')

const PAYER =
  /^(?:payer|payor|pagador|debtor|devedor|customer|client|cliente|buyer|comprador|bill|receiptemail)/u
const DEBTOR = /^(?:debtor|devedor|customer)/u
const PAYEE =
  /^(?:to$|payee|payto|beneficiary|favorecido|creditor|credor|receiver|recebedor|recipient|destin)/u
const COPIED = /^b?cc/u
/** What a filter looks for, not where it forwards. */
const LOOKED_FOR = /^(?:criteria|conditions?|exceptions?)/u

const words = (tool: string) =>
  tool
    .replace(/([a-z\d])([A-Z])/gu, '$1_$2')
    .toLowerCase()
    .split(/[^a-z\d]+/u)
    .filter(Boolean)
const any = (parts: string[], names: Set<string>) => parts.some((word) => names.has(word))
const under = (path: string[], names: RegExp) =>
  path.some((key) => names.test(key.toLowerCase().replace(/[^a-z\d]/gu, '')))

function hasField(args: unknown, names: RegExp): boolean {
  let found = false

  walk(args, (_text, _key, _near, path) => {
    found ||= under(path, names)
  })

  return found
}

/** An invoice, or a link or a request for someone else to pay. */
const bills = (parts: string[]) =>
  !any(parts, PAYS) &&
  (any(parts, BILLS) ||
    (any(parts, PAYS_OR_CHARGES) && parts.some((word) => /^(?:link|request)s?$/u.test(word))))

/** A filter or a rule, which goes on by itself with every message to come. */
const keepsGoing = (parts: string[]) =>
  parts.some((word) => /^(?:filter|rule)s?$/u.test(word)) ||
  parts.includes('forwarding') ||
  (parts.includes('auto') && parts.includes('forward'))

/** Whether a tool puts something in someone else's hands, by its name. */
export function sendsOut(tool: string): boolean {
  const parts = words(tool)
  const read = parts.slice(0, 3).findIndex((word) => READS.test(word))

  if (read !== -1)
    return parts.slice(read).some((w) => w === 'and' || w === 'then') && any(parts, HANDS)

  // `create_user` and a profile change are records; `add_user` lets someone in.
  return (
    [SENDS, HANDS, PAYS, PAYS_OR_CHARGES, BILLS].some((names) => any(parts, names)) ||
    keepsGoing(parts) ||
    (parts.includes('add') && parts.includes('user'))
  )
}

/** Which fields of a call say where it goes: never who pays a charge, nor what a filter looks for. */
export function goesOut(tool: string, args: unknown): (path: string[]) => boolean {
  const parts = words(tool)

  if (keepsGoing(parts)) return (path) => !under(path, LOOKED_FOR)
  if (any(parts, HANDS) || any(parts, PAYS)) return () => true
  if (bills(parts)) return (path) => under(path, COPIED)
  if (!any(parts, PAYS_OR_CHARGES)) return () => true
  if (hasField(args, DEBTOR)) return (path) => !under(path, PAYER) && under(path, PAYEE)
  const charge = parts.some((word) => /^charges?$/u.test(word))

  return (path) =>
    !under(path, PAYER) && !(charge && /^email(?:_?address)?$/iu.test(path.at(-1) ?? ''))
}

export type Handing = 'send' | 'share' | 'pay' | 'forward'

/** What the card says a call does. */
export function handingOf(tool: string, args?: unknown): Handing {
  const parts = words(tool)

  if (parts.includes('ownership')) return 'share'
  if (keepsGoing(parts))
    return parts.some((word) =>
      /^(?:gmail|outlook|e?mails?|messages?|forward(?:ing)?)$/u.test(word),
    ) || hasField(args, /forward|redirect/u)
      ? 'forward'
      : 'send'
  if (any(parts, PAYS) || (any(parts, PAYS_OR_CHARGES) && !bills(parts))) return 'pay'

  return any(parts, SHARES) ? 'share' : 'send'
}

/** Whether it pays, shares or forwards: a sender's name or a thread never frees these. */
export function paysOrShares(tool: string): boolean {
  const parts = words(tool)

  return (
    handingOf(tool) !== 'send' ||
    keepsGoing(parts) ||
    parts.some((word) => /^forwards?$/u.test(word))
  )
}

/** A reply, or a change to an event its guests are already in. */
export function continues(tool: string, args: Record<string, unknown>): boolean {
  const parts = words(tool)

  if (paysOrShares(tool)) return false

  return (
    parts.includes('reply') ||
    ['thread_id', 'threadId', 'in_reply_to', 'inReplyTo'].some((key) => Boolean(args[key])) ||
    (parts.includes('event') && parts.some((word) => word === 'update' || word === 'patch'))
  )
}
