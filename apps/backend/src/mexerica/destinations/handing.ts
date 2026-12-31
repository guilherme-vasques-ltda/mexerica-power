// What a call does with an address, by the name of its tool: send, share, pay or go on with a reply.
const READS = /^(?:get|list|search|find|fetch|read|query|lookup|check|validate|delete|remove)$/u
const SENDS = new Set(
  'event permission permissions member members attendee attendees guest guests draft message email mail filter rule collaborator collaborators access envelope invoice meeting wire payment payout'.split(
    ' ',
  ),
)
/** Verbs that hand something over, wherever they are in the name. */
const HANDS = new Set(
  'send sends share shares sharing invite invites forward forwards forwarding reply compose pay transfer post grant'.split(
    ' ',
  ),
)
const PAYS_OR_SHARES = new Set(
  'share shares sharing permission permissions access grant member members collaborator collaborators user pay payment payout transfer wire invoice forward forwards forwarding filter filters rule rules'.split(
    ' ',
  ),
)

const words = (tool: string) =>
  tool
    .replace(/([a-z\d])([A-Z])/gu, '$1_$2')
    .toLowerCase()
    .split(/[^a-z\d]+/u)
    .filter(Boolean)

/** Whether a tool puts something in someone else's hands, by its name. */
export function sendsOut(tool: string): boolean {
  const parts = words(tool)

  const reads = parts.slice(0, 3).some((w) => READS.test(w))

  if (reads)
    return (
      parts.slice(parts.findIndex((w) => READS.test(w))).includes('and') &&
      parts.some((w) => HANDS.has(w))
    )

  // `create_user` and a profile change are records; `add_user` lets someone in.
  return (
    parts.some((word) => SENDS.has(word) || HANDS.has(word)) ||
    (parts.includes('add') && parts.includes('user'))
  )
}

/** Whether it pays, shares or keeps forwarding: a sender's name or a thread never frees these. */
export const paysOrShares = (tool: string) => words(tool).some((word) => PAYS_OR_SHARES.has(word))

export type Handing = 'send' | 'share' | 'pay'

/** What the card says a call does. */
export function handingOf(tool: string): Handing {
  const parts = words(tool)

  if (parts.includes('ownership')) return 'share'
  if (parts.some((word) => /^(?:pay|payment|payout|transfer|wire)$/u.test(word))) return 'pay'

  return parts.some((word) =>
    /^(?:shar(?:e|es|ing)|permissions?|members?|access|grant|collaborators?|user)$/u.test(word),
  )
    ? 'share'
    : 'send'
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
