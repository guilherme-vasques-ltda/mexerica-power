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

type CreatedAt = { createdAt?: { $gte?: Date; $lt?: Date } }

/** The posts outside every span, as filters to exclude: everything when there is no span. */
export function outsideSpans(spans: GuestSpan[]): CreatedAt[] {
  const sorted = [...spans].sort((a, b) => a.from.getTime() - b.from.getTime())
  const gaps: CreatedAt[] = []
  let start: Date | undefined

  for (const span of sorted) {
    if (!start || span.from > start)
      gaps.push({ createdAt: { ...(start ? { $gte: start } : {}), $lt: span.from } })
    if (!span.to) return gaps
    start = !start || span.to > start ? span.to : start
  }

  return start ? [...gaps, { createdAt: { $gte: start } }] : [{}]
}
