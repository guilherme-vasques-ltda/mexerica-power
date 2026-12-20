import { mailRecord } from './mail-budget'
import { MESSAGE_IDS, validMailDate } from './mail-metadata'

import type { MailBudget } from './mail-budget'

export const MAIL_ADDRESSES = new Set([
  'from',
  'sender',
  'to',
  'cc',
  'bcc',
  'replyTo',
  'reply_to',
  'toRecipients',
  'to_recipients',
  'ccRecipients',
  'cc_recipients',
  'bccRecipients',
  'bcc_recipients',
  'recipients',
])
export const MAIL_HEADERS = new Set([
  'headers',
  'internetMessageHeaders',
  'internet_message_headers',
])

const MAILBOX = /^[a-z\d.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z\d](?:[a-z\d.-]{0,251}[a-z\d])?$/iu

export function mailboxAddress(value: unknown): value is string {
  return typeof value === 'string' && MAILBOX.test(value)
}

export type MailHeader = { name: string; value: string }
type AddText = (
  value: string,
  write: (clean: string) => void,
  options?: { subject?: boolean },
) => void
const ADDRESS_HEADER = new Set(['from', 'to', 'cc'])
const TRANSPORT_HEADERS = new Set(['auto-submitted', 'list-id', 'list-unsubscribe', 'precedence'])

const ENCODED_WORD = /=\?[^?\s]{1,80}\?[bq]\?/iu

function namedAddress(value: string, add: AddText, write: (clean: string) => void) {
  if (mailboxAddress(value)) {
    write(value)

    return
  }
  const ending = /^([^<>\r\n]{0,256})\s*<([^<>]{1,320})>$/u.exec(value)

  if (!ending || !mailboxAddress(ending[2])) return
  const address = ending[2]
  const name = ending[1]!.trim()

  if (!name || ENCODED_WORD.test(name)) write(address)
  else
    add(name, (clean) => {
      write(`${clean} <${address}>`)
    })
}

/** Keeps validated mailboxes even when an unsupported display name must be dropped. */
export function projectAddress(
  value: unknown,
  add: AddText,
  budget: MailBudget,
  depth: number,
  sender?: (address: string) => void,
): unknown {
  if (Array.isArray(value)) {
    const addresses: unknown[] = []

    for (const item of value) {
      budget.visit(depth + 1)
      addresses.push(projectAddress(item, add, budget, depth + 1, sender))
    }

    return addresses.filter((address) => address !== undefined)
  }
  if (!mailRecord(value)) return undefined
  const out: Record<string, unknown> = {}

  for (const key of [
    'address',
    'email',
    'emailAddress',
    'email_address',
    'name',
    'displayName',
    'display_name',
  ]) {
    if (!Object.hasOwn(value, key)) continue
    budget.visit(depth + 1)
    const item = value[key]

    if (mailboxAddress(item) && ['address', 'email', 'emailAddress', 'email_address'].includes(key))
      out[key] = item
    else if (key === 'emailAddress' || key === 'email_address')
      out[key] = projectAddress(item, add, budget, depth + 1, sender)
    else if (
      typeof item === 'string' &&
      ['name', 'displayName', 'display_name'].includes(key) &&
      !ENCODED_WORD.test(item)
    ) {
      add(item, (clean) => {
        out[key] = clean
      })
    }
  }

  return out
}

export function renderAddresses(value: string, add: AddText, write: (clean: string) => void) {
  const rendered: string[] = []
  const addresses = value.matchAll(/(?:[^,"<>]|"[^"\r\n]{0,256}"|<[^<>\r\n]{0,320}>)+/gu)

  for (const match of addresses) {
    const index = rendered.length

    rendered.push('')
    namedAddress(match[0].trim(), add, (clean) => {
      rendered[index] = clean
      write(rendered.filter(Boolean).join(', '))
    })
  }
}

export function readMailHeaders(
  value: unknown,
  budget: MailBudget,
  depth: number,
  add: AddText,
  signals: MailHeader[],
): MailHeader[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: MailHeader[] = []

  for (const item of value) {
    budget.visit(depth + 1)
    if (!mailRecord(item) || typeof item.name !== 'string' || typeof item.value !== 'string')
      continue
    const key = item.name.trim().toLowerCase()

    if (key.length > 64) continue
    const header = { name: item.name.trim(), value: '' }

    if (key === 'subject') {
      out.push(header)
      add(
        item.value,
        (clean) => {
          header.value = clean
        },
        { subject: true },
      )
    } else if (TRANSPORT_HEADERS.has(key) || ADDRESS_HEADER.has(key)) {
      budget.text(item.value)
      if (item.value.length <= 8192) signals.push({ name: key, value: item.value })
      if (ADDRESS_HEADER.has(key) && item.value.length <= 8192) {
        out.push(header)
        renderAddresses(item.value, add, (clean) => {
          header.value = clean
        })
      }
    } else if (
      (key === 'date' && validMailDate(item.value)) ||
      (['message-id', 'in-reply-to', 'references'].includes(key) &&
        item.value.length <= 4096 &&
        MESSAGE_IDS.test(item.value))
    ) {
      budget.text(item.value)
      out.push({ name: header.name, value: item.value })
    }
  }

  return out
}
