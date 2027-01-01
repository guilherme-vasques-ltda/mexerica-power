// What a call does with an address, by the name of its tool and its fields: send, share, pay, keep
// forwarding, or go on with a reply.
import { walk } from './addresses'

const READS = /^(?:get|list|search|find|fetch|read|query|lookup|check|validate|delete|remove)$/u
const listed = (text: string) => new Set(text.split(' '))
const SENDS = listed(
  'acl acls event permission permissions member members attendee attendees guest guests draft message email mail filter rule collaborator collaborators access envelope meeting',
)
/** Verbs that hand something over, wherever they are in the name. */
const HANDS = listed(
  'send sends share shares sharing invite invites forward forwards forwarding reply compose pay transfer post grant',
)
const SHARES = listed(
  'acl acls share shares sharing permission permissions member members access grant collaborator collaborators user',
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
/** Who a bill is addressed to. */
const BILLED = /^(?:to$|sendto|(?:primary)?recipient)/u
const PAYEE =
  /^(?:payee|payto|beneficiary|favorecido|creditor|credor|receiver|recebedor|destin|iban|account|chave|pixkey)/u
/** What a filter looks for, not where it forwards. */
const LOOKED_FOR = /^(?:criteria|conditions?|exceptions?)/u

/** The words in a tool's name, however it joins them. */
export const words = (tool: string) =>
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
  (any(parts, PAYS_OR_CHARGES)
    ? parts.some((word) => /^(?:link|request)s?$/u.test(word))
    : any(parts, BILLS))

/** A filter or a rule, which goes on by itself with every message to come. */
const keepsGoing = (parts: string[]) =>
  parts.some((word) => /^(?:filter|rule)s?$/u.test(word)) ||
  parts.includes('forwarding') ||
  (parts.includes('auto') && parts.includes('forward'))

/** Standing access to what belongs to the person, not to one message or one file. */
export type Access = 'mailbox' | 'calendar' | 'owner'

const GIVES = listed(
  'acl acls permission permissions access grant delegate delegates delegation delegations',
)
const DELEGATES = /^delegat(?:e|es|ion|ions)$/u
const FILES = listed('file files folder folders doc docs document documents sheet sheets')
const WORK = /^(?:tasks?|jobs?|work|issues?|agents?)$/u
const MAILBOX = /^(?:mailbox|mailboxes|inbox)$/u

function accessOf(parts: string[], args: unknown): Access | undefined {
  const some = (names: RegExp) => parts.some((word) => names.test(word))

  if (!some(/^events?$/u)) {
    const gives = any(parts, GIVES)
    const opens =
      gives ||
      some(/^(?:shar(?:e|es|ing)|members?|collaborators?)$/u) ||
      (parts.includes('add') && parts.includes('user'))

    // `insert_acl_rule` says which calendar only in its fields.
    if ((some(/calendars?$/u) && opens) || (gives && hasField(args, /^calendar/u)))
      return 'calendar'
    if (some(MAILBOX) && (opens || some(/^invites?$/u))) return 'mailbox'
    // `email` may only be how a file is shared; `mail`, `gmail` and `outlook` name the account.
    const mail =
      some(/^(?:gmail|outlook|mail)$/u) ||
      (some(/^emails?$/u) && !any(parts, FILES) && !some(/drive$/u))

    // `delegate_task` hands over work, not an account.
    if (!some(WORK) && (some(DELEGATES) || (gives && mail))) return 'mailbox'
  }
  let owner =
    parts.includes('ownership') ||
    // `set_file_owner`, not the owner of a deal or a ticket.
    (some(/^owners?$/u) && (parts.includes('transfer') || any(parts, FILES) || some(/drive$/u)))

  if (any(parts, SHARES) || some(/^(?:invite|add)$/u))
    walk(args, (text, key) => {
      owner ||=
        /role|permission|access|level/iu.test(key) &&
        /(?:^|[/.:])(?:co-?)?(?:owner|organizer)$/iu.test(text.trim())
    })

  return owner ? 'owner' : undefined
}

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
    accessOf(parts, undefined) !== undefined ||
    (parts.includes('add') && parts.includes('user'))
  )
}

/** Which fields of a call say where it goes: never who pays a charge, nor what a filter looks for. */
export function goesOut(tool: string): (path: string[]) => boolean {
  const parts = words(tool)

  if (keepsGoing(parts)) return (path) => !under(path, LOOKED_FOR)
  if (any(parts, HANDS) || any(parts, PAYS)) return () => true
  const bill = bills(parts)

  if (!bill && !any(parts, PAYS_OR_CHARGES)) return () => true
  const toBePaid = bill || parts.some((word) => /^charges?$/u.test(word))

  return (path) =>
    !under(path, PAYER) &&
    !(bill && under(path, BILLED)) &&
    !(toBePaid && /^email(?:_?address)?$/iu.test(path.at(-1) ?? ''))
}

export type Handing = 'send' | 'share' | 'pay' | 'forward' | Access

/** What the card says a call does. */
export function handingOf(tool: string, args?: unknown): Handing {
  const parts = words(tool)
  const access = accessOf(parts, args)

  if (access) return access
  if (
    keepsGoing(parts) &&
    (parts.some((word) => /^(?:gmail|outlook|e?mails?|messages?|forward(?:ing)?)$/u.test(word)) ||
      hasField(args, /forward|redirect|copyto|^b?cc/u))
  )
    return 'forward'
  if (any(parts, PAYS) || (bills(parts) ? hasField(args, PAYEE) : any(parts, PAYS_OR_CHARGES)))
    return 'pay'

  return any(parts, SHARES) ? 'share' : 'send'
}

/** Whether it pays, shares or forwards: a sender's name or a thread never frees these. */
export function paysOrShares(tool: string, args?: unknown): boolean {
  const parts = words(tool)

  return (
    handingOf(tool, args) !== 'send' ||
    keepsGoing(parts) ||
    parts.some((word) => /^forwards?$/u.test(word))
  )
}

/** A reply, or a change to an event its guests are already in. */
export function continues(tool: string, args: Record<string, unknown>): boolean {
  const parts = words(tool)

  if (paysOrShares(tool, args)) return false

  return (
    parts.includes('reply') ||
    ['thread_id', 'threadId', 'in_reply_to', 'inReplyTo'].some((key) => Boolean(args[key])) ||
    (parts.includes('event') && parts.some((word) => word === 'update' || word === 'patch'))
  )
}
