import { db } from '@/lib/db'

import { publicBotsEnabled } from './public-bots'

import type { GuestSpan } from '@/lib/agent/db/channels'

/**
 * When this server first ran with public Bots off, kept across restarts until they are on again.
 * `cycle` is the sweep releasing them, `releasedAt` the database's time once it did.
 */
export const offState = () =>
  db().collection<{ _id: 'off'; since: Date; cycle?: number; releasedAt?: Date }>(
    'mexerica_public_bots_state',
  )

/** A new sweep cycle, higher than every one before it. */
export async function nextSweepCycle(): Promise<number> {
  const counter = await db()
    .collection<{ _id: 'cycle'; n: number }>('mexerica_public_bots_state')
    .findOneAndUpdate(
      { _id: 'cycle' },
      { $inc: { n: 1 } },
      { upsert: true, returnDocument: 'after' },
    )

  if (!counter) throw new Error('No public Bots sweep cycle')

  return counter.n
}

/** A span its owner may read ends no later than `offSince`, and never before it began. */
export const endBy = (span: GuestSpan, offSince: Date): Date =>
  new Date(
    Math.max(span.from.getTime(), Math.min(span.to?.getTime() ?? Infinity, offSince.getTime())),
  )

/** When public Bots went off, while a server still has to close what its owners may read. */
export async function publicBotsCut(): Promise<Date | undefined> {
  return (await offState().findOne({ _id: 'off' }))?.since
}

/**
 * Whether a Bot may act where it is only a guest: public Bots are on, and every span was closed at
 * the time they went off before they were released again. Until then it is shut out, fail closed.
 */
export async function guestBotsOpen(): Promise<boolean> {
  if (!publicBotsEnabled()) return false
  const state = await offState().findOne({ _id: 'off' })

  return !state || Boolean(state.releasedAt)
}

/**
 * What a Bot's owner may read, fail closed while public Bots are going back on: until a sweep has
 * ended every span at `cut`, every read ends there too, a span opened later included. `cut` is
 * read before the chat, so a sweep that ends spans and forgets it meanwhile never leaves one open.
 */
export const readableSpans = (spans: GuestSpan[], cut: Date | undefined): GuestSpan[] =>
  cut ? spans.map((span) => ({ ...span, to: endBy(span, cut) })) : spans

/** A span reopened when public Bots were released starts at a post's number, never at a time. */
export type ReleasedSpan = GuestSpan & { fromIndex?: number }

type SpanPosts = { index?: { $gte: number }; createdAt?: { $gte?: Date; $lt?: Date } }

/**
 * The posts each span lets its owner read. One reopened at a release starts at the first post
 * numbered after it, so a post with no number, or numbered before it, stays out whatever its time.
 */
export function spanPosts(spans: ReleasedSpan[]): SpanPosts[] {
  return spans.map((span) => {
    const to = span.to ? { $lt: span.to } : {}

    if (span.fromIndex === undefined) return { createdAt: { $gte: span.from, ...to } }
    if (span.to && span.to <= span.from) return { createdAt: { $gte: span.from, $lt: span.from } }

    return { index: { $gte: span.fromIndex }, ...(span.to ? { createdAt: to } : {}) }
  })
}

/** The posts outside every span, as filters to exclude: everything when there is no span. */
export function outsideSpans(spans: ReleasedSpan[]): object[] {
  const inside = spanPosts(spans)

  return inside.length ? [{ $nor: inside }] : [{}]
}
