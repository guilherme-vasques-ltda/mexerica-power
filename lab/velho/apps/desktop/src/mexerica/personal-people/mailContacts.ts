// Reads who the person wrote to in a period, one page at a time, with the calls the E-mail page
// already makes. Only names, addresses and dates are looked at, and nothing is kept.
import {
  addNames,
  addRecipients,
  nameless,
} from '../../../../../packages/personal-areas/src/people-from-mail'

import type { MailContact } from '../../../../../packages/personal-areas/src/people-from-mail'
import type {
  FolderRole,
  MailAccount,
  MessageSummary,
} from '../../../shared/mexerica/mail-contract'
import type { MailClient } from '../mail/client'

/** Gmail answers one message at a time: more than this would take minutes. */
const MAX_MESSAGES = 1_000
const DAY = 86_400_000

type Period = { days: number; search: boolean; signal: AbortSignal }

/** Walks a folder from the newest message back; false when messages of the period were left. */
async function walk(
  client: MailClient,
  accountId: string,
  role: FolderRole,
  { days, search, signal }: Period,
  visit: (messages: MessageSummary[]) => boolean,
): Promise<boolean> {
  const folder = (await client.folders(accountId)).find((each) => each.role === role)

  if (!folder) throw new Error(`no ${role} folder`)
  const since = Date.now() - days * DAY
  let cursor: string | undefined
  let read = 0

  do {
    signal.throwIfAborted()
    const page = await client.messages(
      accountId,
      folder.path,
      // An older server would look for these words instead; there the dates below are enough.
      search ? `newer_than:${String(days)}d` : undefined,
      cursor,
    )

    signal.throwIfAborted()
    const recent = page.messages.filter(({ date }) => Date.parse(date) >= since)

    read += page.messages.length
    if (!visit(recent) || !recent.length) return true
    cursor = page.nextCursor ?? undefined
  } while (cursor && read < MAX_MESSAGES)

  return !cursor
}

export type SentContacts = {
  contacts: MailContact[]
  /** Accounts that could not be read to the end, by address, and why the last one was not. */
  failed: string[]
  error?: Error
  /** Some account had more messages in the period than are read. */
  capped: boolean
}

export async function readSentContacts(
  client: MailClient,
  accounts: readonly MailAccount[],
  period: Period,
  onRead: (count: number) => void,
): Promise<SentContacts> {
  const found = new Map<string, MailContact>()
  const own = accounts.map(({ address }) => address)
  const result: SentContacts = { contacts: [], failed: [], capped: false }
  let count = 0

  for (const account of accounts) {
    try {
      const whole = await walk(client, account.id, 'sent', period, (messages) => {
        addRecipients(found, messages, own)
        count += messages.length
        onRead(count)

        return true
      })

      if (!whole) result.capped = true
    } catch (error) {
      period.signal.throwIfAborted()
      result.failed.push(account.address)
      result.error = error instanceof Error ? error : new Error(String(error))
    }
  }
  for (const account of accounts) {
    if (!nameless(found)) break
    await walk(client, account.id, 'inbox', period, (messages) => {
      addNames(found, messages)

      return nameless(found)
    }).catch(() => period.signal.throwIfAborted())
  }
  result.contacts = [...found.values()]

  return result
}
