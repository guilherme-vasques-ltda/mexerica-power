// One Slack message read for one account. Live deliveries and recovered pages both come through
// here, so a repeat or an older message changes nothing whichever way it arrives.
import { keepExcerpt } from './excerpts'
import { holdActivity, recordActivity } from './store'
import { mentionedIds, versionOf } from './text'

import type { InboxAccountRow } from '../store'

/** Kinds of message a person writes or reads as new; edits, deletions and notices are not. */
const MESSAGES = new Set(['bot_message', 'file_share', 'me_message', 'thread_broadcast'])

export type RawMessage = {
  subtype?: unknown
  user?: unknown
  bot_id?: unknown
  text?: unknown
  ts?: unknown
  thread_ts?: unknown
}

export type Message = {
  channelId: string
  threadTs: string
  ts: string
  version: number
  authorId?: string
  bot: boolean
  text: string
  mentioned: string[]
}

const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

export function readMessage(raw: RawMessage, channelId: string): Message | null {
  const ts = string(raw.ts)
  const version = ts ? versionOf(ts) : null
  const subtype = string(raw.subtype)

  if (subtype !== undefined && !MESSAGES.has(subtype)) return null
  if (!ts || version === null) return null
  const text = string(raw.text) ?? ''

  return {
    channelId,
    threadTs: string(raw.thread_ts) ?? ts,
    ts,
    version,
    authorId: string(raw.user),
    bot: subtype === 'bot_message' || raw.bot_id !== undefined,
    text,
    mentioned: mentionedIds(text),
  }
}

/** Whether a message is something waiting on this account. */
export function concerns(account: InboxAccountRow, message: Message, followed: boolean): boolean {
  // What the person wrote is nothing waiting on them.
  if (account.externalUserId === message.authorId) return false

  // A bot's message concerns them only when it names them.
  return message.mentioned.includes(account.externalUserId) || (followed && !message.bot)
}

export async function applyMessage(
  account: InboxAccountRow,
  message: Message,
  followed: boolean,
  now: number,
  /** The delivering workspace, when the account's access could not be checked. */
  heldFrom?: string,
): Promise<void> {
  const { channelId, threadTs, ts, version, authorId } = message

  if (!concerns(account, message, followed)) return
  const mention = message.mentioned.includes(account.externalUserId)
  const activity = { channelId, threadTs, ts, version, authorId, mention, create: mention }

  if (heldFrom) await holdActivity(account, { ...activity, from: heldFrom }, now)
  else if (!(await recordActivity(account, activity, now))) return
  const accountId = account._id.toHexString()

  keepExcerpt(accountId, `${channelId}:${threadTs}`, ts, message.text, now)
}
