// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page's rules that need no screen: addresses, replies, presets and the merged inbox.
import { MAIL_LIMITS } from '../../../shared/mexerica/mail-contract.ts'

import type { DraftStart } from './draft-fields.ts'
import type {
  DraftInput,
  FolderRole,
  MailEndpoint,
  MailPerson,
  Message,
  MessageSummary,
} from '../../../shared/mexerica/mail-contract.ts'

/** The same shape the server accepts (zod's email). */
const EMAIL = /^(?!\.)(?!.*\.\.)([a-z0-9_'+\-.]*)[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/iu
/** The same shape the server accepts for a mail server name. */
const HOST = /^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]*$/u

export const isAddress = (value: string) => value.length <= 254 && EMAIL.test(value)
export const isHost = (value: string) => value.length <= 253 && HOST.test(value)

/** Splits on commas, semicolons and line breaks that are not inside quotes or angle brackets. */
function splitRecipients(value: string): string[] {
  const parts: string[] = []
  let current = ''
  let quoted = false
  let angled = false

  for (const char of value) {
    if (char === '"') quoted = !quoted
    else if (char === '<' && !quoted) angled = true
    else if (char === '>' && !quoted) angled = false
    if (!quoted && !angled && (char === ',' || char === ';' || char === '\n')) {
      parts.push(current)
      current = ''
    } else current += char
  }
  parts.push(current)

  return parts.map((part) => part.trim()).filter(Boolean)
}

export function parseRecipients(value: string): { people: MailPerson[]; invalid: boolean } {
  const people: MailPerson[] = []
  let invalid = false

  for (const part of splitRecipients(value)) {
    const open = part.endsWith('>') ? part.lastIndexOf('<') : -1
    const address = (open === -1 ? part : part.slice(open + 1, -1)).trim()
    const name =
      open === -1
        ? ''
        : part
            .slice(0, open)
            .trim()
            .replace(/^"(.*)"$/u, '$1')
            .slice(0, 200)

    if (isAddress(address)) people.push({ name, address })
    else invalid = true
  }

  return { people, invalid }
}

export function formatRecipients(people: MailPerson[]): string {
  return people
    .map(({ name, address }) => {
      const clean = name.replace(/["<>\r\n]/gu, ' ').trim()

      if (!clean || clean === address) return address

      const shown = /[,;]/u.test(clean) ? `"${clean}"` : clean

      return `${shown} <${address}>`
    })
    .join(', ')
}

export const personName = (person: MailPerson | undefined) => person?.name || person?.address || ''

export const replySubject = (subject: string) =>
  /^re:/iu.test(subject) ? subject : `Re: ${subject}`.slice(0, 998)

const forwardSubject = (subject: string) =>
  /^(?:fwd?|enc):/iu.test(subject) ? subject : `Fwd: ${subject}`.slice(0, 998)

/** What a forwarded message starts as; `heading` is its translated date, people and subject. */
export function forwardDraft(message: Message, heading: string): DraftStart {
  return {
    accountId: message.accountId,
    to: [],
    cc: [],
    bcc: [],
    subject: forwardSubject(message.subject),
    text: `\n\n${heading}\n\n${message.text.trimEnd()}`.slice(0, MAIL_LIMITS.bodyChars),
    forward: message.id,
  }
}

export type Everyone = {
  to: MailPerson[]
  cc: MailPerson[]
  /** The person is in neither To nor Cc, so they may have been a hidden recipient. */
  hiddenCopy: boolean
}

/**
 * Who an answer to everyone goes to; `own` is every address the person connected. The cases in
 * shared/mexerica/mail-reply-all-cases.json are the rule for the mobile apps too.
 */
export function replyAllTo(
  message: Pick<Message, 'from' | 'to' | 'cc' | 'replyTo'>,
  own: string[],
): Everyone {
  const mine = new Set(own.map((address) => address.toLowerCase()))
  const isMine = ({ address }: MailPerson) => mine.has(address.toLowerCase())
  const written = message.from.some(isMine)
  const answer = message.replyTo.length ? message.replyTo : message.from
  const seen = new Set(mine)
  const take = (people: MailPerson[]) =>
    people.filter(({ address }) => {
      const key = address.toLowerCase()

      if (seen.has(key) || !isAddress(address)) return false
      seen.add(key)

      return true
    })
  const to = take(written ? message.to : [...answer, ...message.to])
  const cc = take(message.cc)

  return {
    to: to.length ? to : cc,
    cc: to.length ? cc : [],
    hiddenCopy: !written && ![...message.to, ...message.cc].some(isMine),
  }
}

/** What a reply starts as; `intro` is the translated "On …, … wrote:" line. */
export function replyDraft(message: Message, intro: string, own = ''): DraftInput {
  // Answering one's own sent message goes on to the people it was sent to.
  const mine = message.from[0]?.address.toLowerCase() === own.toLowerCase()
  const sender = mine ? message.to : message.from
  const quoted = message.text
    .trimEnd()
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n')

  return {
    accountId: message.accountId,
    to: message.replyTo.length ? message.replyTo : sender,
    cc: [],
    bcc: [],
    subject: replySubject(message.subject),
    text: message.text.trim() ? `\n\n${intro}\n${quoted}`.slice(0, 200_000) : '',
    replyTo: message.id,
  }
}

export type MailPreset = {
  id: string
  label: string
  imap: MailEndpoint
  smtp: MailEndpoint
}

const tls = (host: string, port: 993 | 465): MailEndpoint => ({ host, port, security: 'tls' })

/** Only the providers' published server names: nothing here changes what the app does. */
export const MAIL_PRESETS: MailPreset[] = [
  {
    id: 'icloud',
    label: 'iCloud',
    imap: tls('imap.mail.me.com', 993),
    smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
  },
  {
    id: 'yahoo',
    label: 'Yahoo',
    imap: tls('imap.mail.yahoo.com', 993),
    smtp: tls('smtp.mail.yahoo.com', 465),
  },
  {
    id: 'fastmail',
    label: 'Fastmail',
    imap: tls('imap.fastmail.com', 993),
    smtp: tls('smtp.fastmail.com', 465),
  },
  {
    id: 'zoho',
    label: 'Zoho Mail',
    imap: tls('imap.zoho.com', 993),
    smtp: tls('smtp.zoho.com', 465),
  },
]

export type Loaded = { messages: MessageSummary[]; more: boolean }

/**
 * Inboxes of several accounts as one list by date. A message older than the oldest one loaded of an
 * account that has more stays back, so loading more never puts a message above one already shown.
 */
export function mergeInboxes(inboxes: Loaded[]): { messages: MessageSummary[]; more: boolean } {
  let boundary = -Infinity

  for (const { messages, more } of inboxes) {
    if (!more || !messages.length) continue
    boundary = Math.max(boundary, Math.min(...messages.map((m) => Date.parse(m.date) || 0)))
  }
  const messages = inboxes
    .flatMap((inbox) => inbox.messages)
    .filter((message) => (Date.parse(message.date) || 0) >= boundary)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))

  return { messages, more: inboxes.some((inbox) => inbox.more) }
}

export const messageKey = (message: { accountId: string; id: string }) =>
  `${message.accountId}\n${message.id}`

export type ListedPage = {
  cursors: Record<string, string | null>
  inboxes: { accountId: string; messages: MessageSummary[] }[]
}

/** The loaded pages as the one list on screen, each message once. */
export function listedMessages(pages: ListedPage[]): MessageSummary[] {
  const cursors: ListedPage['cursors'] = Object.assign({}, ...pages.map((page) => page.cursors))
  const inboxes = Object.keys(cursors).map((accountId) => ({
    messages: pages.flatMap((page) =>
      page.inboxes
        .filter((inbox) => inbox.accountId === accountId)
        .flatMap((inbox) => inbox.messages),
    ),
    more: Boolean(cursors[accountId]),
  }))
  const merged = inboxes.length > 1 ? mergeInboxes(inboxes).messages : (inboxes[0]?.messages ?? [])

  return [...new Map(merged.map((message) => [messageKey(message), message])).values()]
}

/** The selected messages per account, in the batches one request accepts. */
export function selectionBatches(
  messages: MessageSummary[],
  selected: ReadonlySet<string>,
): { accountId: string; messageIds: string[] }[] {
  const byAccount = new Map<string, string[]>()

  for (const message of messages) {
    if (!selected.has(messageKey(message))) continue
    byAccount.set(message.accountId, [...(byAccount.get(message.accountId) ?? []), message.id])
  }

  return [...byAccount].flatMap(([accountId, ids]) =>
    Array.from({ length: Math.ceil(ids.length / MAIL_LIMITS.bulk) }, (_, index) => ({
      accountId,
      messageIds: ids.slice(index * MAIL_LIMITS.bulk, (index + 1) * MAIL_LIMITS.bulk),
    })),
  )
}

/** The order folders show in, known ones first. */
export const FOLDER_ORDER: FolderRole[] = [
  'inbox',
  'sent',
  'drafts',
  'archive',
  'junk',
  'trash',
  'other',
]
