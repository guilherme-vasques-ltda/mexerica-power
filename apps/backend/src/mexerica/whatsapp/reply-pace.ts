import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { ReplyLimits } from './reply-limits'

/**
 * The bot's recent replies, one record per bot. Every server copy reserves a reply on it with a
 * conditional write on `v`, so two copies never both pass a limit only one reply fits.
 */
type PaceDoc = {
  _id: string
  v: number
  /** The reservation that wrote it last. */
  by?: string
  /** Replies of the last minute. */
  recent: Date[]
  lastAt: Date | null
  /** The last reply to each chat, kept while it still holds the gap back. */
  chats: Record<string, Date>
}

const pace = () => db().collection<PaceDoc>('mexerica_whatsapp_pace')

const MINUTE = 60_000

/** `by` names the reservation this reply wrote. */
export type PaceAnswer = { ok: true; by?: string } | { ok: false; waitMs: number }

/** When the limits let the next reply to `chatId` out; `lastIn` is the contact's last message. */
export function nextReplyAt(
  doc: Pick<PaceDoc, 'recent' | 'lastAt' | 'chats'> | null,
  limits: ReplyLimits,
  chatId: string,
  lastIn: Date | null,
  now: Date,
): number {
  const recent = (doc?.recent ?? []).filter((at) => at.getTime() > now.getTime() - MINUTE)
  const full = recent.length >= limits.perMinute
  const last = doc?.chats[chatId]

  return Math.max(
    lastIn ? lastIn.getTime() + limits.delaySeconds * 1000 : 0,
    doc?.lastAt ? doc.lastAt.getTime() + limits.anyGapSeconds * 1000 : 0,
    last ? last.getTime() + limits.contactGapSeconds * 1000 : 0,
    full ? (recent[recent.length - limits.perMinute]?.getTime() ?? 0) + MINUTE : 0,
  )
}

/**
 * Takes one reply to `chatId` now when the limits allow it; else how long to wait. A reply taken
 * here counts even if the send then fails: a send of unknown outcome is never tried twice.
 */
export async function reserveReply(
  botId: string,
  chatId: string,
  limits: ReplyLimits,
  lastIn: Date | null,
  now: () => Date = () => new Date(),
): Promise<PaceAnswer> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const at = now()
    const doc = await pace().findOne({ _id: botId })
    const next = nextReplyAt(doc, limits, chatId, lastIn, at)

    if (next > at.getTime()) return { ok: false, waitMs: next - at.getTime() }
    const keepChat = limits.contactGapSeconds * 1000
    const chats = Object.fromEntries(
      Object.entries(doc?.chats ?? {}).filter(
        ([, last]) => last.getTime() > at.getTime() - keepChat,
      ),
    )
    const recent = (doc?.recent ?? []).filter((last) => last.getTime() > at.getTime() - MINUTE)
    const by = randomUUID()
    const set = { recent: [...recent, at], lastAt: at, chats: { ...chats, [chatId]: at }, by }

    if (!doc) {
      const inserted = await pace()
        .insertOne({ _id: botId, v: 1, ...set })
        .then(() => true)
        .catch((error: unknown) => {
          if (isDuplicateKey(error)) return false
          throw error
        })

      if (inserted) return { ok: true, by }
      continue
    }
    const won = await pace().updateOne(
      { _id: botId, v: doc.v, by: doc.by ?? { $exists: false } },
      { $set: { ...set, v: doc.v + 1 } },
    )

    if (won.modifiedCount === 1) return { ok: true, by }
  }

  return { ok: false, waitMs: 1000 }
}

/** Forgets the bot's pace, with its number; with `by`, only while no later reservation wrote it. */
export async function forgetPace(botId: string, by?: string): Promise<void> {
  await pace().deleteOne({ _id: botId, ...(by === undefined ? {} : { by }) })
}
