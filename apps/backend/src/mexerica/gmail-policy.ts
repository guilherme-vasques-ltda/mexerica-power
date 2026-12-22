import { AppError } from '@/lib/errors'

import { mailboxAddress } from './mail-addresses'

import type { MailHeader } from './mail-addresses'

export type GmailGrant = { ids: string[]; activeId: string | null }

export const GMAIL_ACTIVE_HINT =
  'Use only this enabled Gmail account. Tell the user which account you are using. If the request names a different account or the sender is unclear, ask the owner to choose in Bot details before acting.'

export const GMAIL_GENERIC_HINT =
  'Use only the Gmail accounts enabled for you. Tell the user which account you are using. If the request names an account that is not enabled or the sender is unclear, ask the owner to enable it in Bot details before acting.'

export function legacyGmailId(
  legacy: { accountId: string | null; frozenAt: Date } | undefined,
  botCreatedAt?: Date,
): string | null {
  if (!legacy || (botCreatedAt && botCreatedAt >= legacy.frozenAt)) return null

  return legacy.accountId
}

export function normalizeGmailName(input: string): string {
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input)) {
    throw new AppError(400, 'invalid_request', 'Connection names cannot contain control characters')
  }
  const name = input.normalize('NFC').trim().replace(/\s+/gu, ' ')

  if (!name || Array.from(name).length > 64) {
    throw new AppError(400, 'invalid_request', 'Connection names must contain 1–64 characters')
  }

  return name
}

export function gmailNameKey(name: string): string {
  return name.toLowerCase().normalize('NFC')
}

export function gmailAccountId(
  grant: GmailGrant | undefined,
  legacyAllowed: boolean,
  legacyId: string | null,
): string | null {
  if (!grant) return legacyAllowed ? legacyId : null

  return grant.activeId && grant.ids.includes(grant.activeId) ? grant.activeId : null
}

export function requireGmailAccount(
  grant: GmailGrant | undefined,
  legacyAllowed: boolean,
  legacyId: string | null,
  requested?: string,
): string {
  const id = gmailAccountId(grant, legacyAllowed, legacyId)

  if (!id) {
    throw new AppError(
      409,
      'personal_credential_account_required',
      'Ask the owner to choose the Gmail account in Bot details before using Gmail.',
    )
  }
  if (requested !== undefined && requested !== id) {
    throw new AppError(
      403,
      'personal_credential_not_selected',
      'This Gmail account is not selected',
    )
  }

  return id
}

export type ReplyHeaderProblem = 'reply_to_mismatch' | 'ambiguous_reply_headers'

export type ReplyHeaderCheck =
  { ok: true } | { ok: false; problem: ReplyHeaderProblem; from?: string; replyTo?: string }

function splitMailboxes(value: string): string[] {
  const parts: string[] = []
  let quoted = false
  let angled = false
  let start = 0

  for (let i = 0; i < value.length; i++) {
    const char = value[i]

    if (quoted && char === '\\') i++
    else if (char === '"') quoted = !quoted
    else if (!quoted && (char === '<' || char === '>')) angled = char === '<'
    else if (!quoted && !angled && char === ',') {
      parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  parts.push(value.slice(start))

  return quoted || angled ? [] : parts
}

function mailboxOf(part: string): string | null {
  const text = part.trim()

  if (mailboxAddress(text)) return text.toLowerCase()
  const named = /^([^<>]*)<([^<>]*)>$/u.exec(text)

  if (!named || !mailboxAddress(named[2])) return null
  const unquotedName = named[1]!.replace(/"(?:[^"\\]|\\.)*"/gu, '')

  return unquotedName.includes('@') ? null : named[2].toLowerCase()
}

/** The mailboxes of an address header, or null when any part of it cannot be read for certain. */
function headerMailboxes(raw: string): string[] | null {
  const value = raw.replace(/\r\n(?=[ \t])/gu, '')

  if (value.length > 8192 || /[\r\n]/u.test(value)) return null
  const mailboxes = splitMailboxes(value).map(mailboxOf)

  return mailboxes.length > 0 && mailboxes.every((mailbox) => mailbox !== null) ? mailboxes : null
}

const headerValues = (headers: readonly MailHeader[], name: string) =>
  headers.filter((header) => header.name.trim().toLowerCase() === name).map(({ value }) => value)

/** The list's posting address, only when the message was addressed to that list. */
function postedList(headers: readonly MailHeader[]): string | null {
  const posts = headerValues(headers, 'list-post')
  const address = posts.length === 1 ? /<mailto:([^<>?\s]+)>/iu.exec(posts[0]!)?.[1] : undefined

  if (!mailboxAddress(address)) return null
  const list = address.toLowerCase()
  const addressed = [...headerValues(headers, 'to'), ...headerValues(headers, 'cc')]

  return addressed.some((value) => headerMailboxes(value)?.includes(list)) ? list : null
}

/**
 * Whether a received message names a single, unambiguous destination for a reply: one From
 * address, and a Reply-To (if any) equal to it. A reply to the mailing list the message went
 * through is also clear.
 */
export function verifyReplySourceHeaders(
  headers: readonly MailHeader[],
  recipient?: string,
): ReplyHeaderCheck {
  const froms = headerValues(headers, 'from')
  const replyTos = headerValues(headers, 'reply-to')
  const from = froms.length === 1 ? headerMailboxes(froms[0]!) : null
  const replyTo = replyTos.length === 1 ? headerMailboxes(replyTos[0]!) : null

  if (from?.length !== 1 || replyTos.length > 1 || (replyTos.length === 1 && !replyTo))
    return { ok: false, problem: 'ambiguous_reply_headers' }
  const list = postedList(headers)

  if (
    list &&
    recipient?.trim().toLowerCase() === list &&
    (from[0] === list || replyTo?.includes(list))
  )
    return { ok: true }
  if (!replyTo) return { ok: true }
  if (replyTo.length !== 1) return { ok: false, problem: 'ambiguous_reply_headers' }

  return replyTo[0] === from[0]
    ? { ok: true }
    : { ok: false, problem: 'reply_to_mismatch', from: from[0], replyTo: replyTo[0] }
}
