import { db } from '@/lib/db'

import type { CalendarSecret } from '../seal'
import type { Collection, ObjectId } from 'mongodb'

/** A calendar the person follows by its link (iCal/ICS), read only. The link is a secret. */
export type CalendarFeed = {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was added in; it ends with that entry. */
  membership: number
  name: string
  /** The link, sealed: many carry a private token. */
  url: CalendarSecret
  /** sha256 of the link, to refuse the same link twice; never shown. */
  urlHash: string
  /** The host and a short fingerprint, the only part of the link the app shows. */
  urlHint: string
  status: 'ok' | 'error'
  lastCheckedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export const calendarFeeds = (): Collection<CalendarFeed> =>
  db().collection<CalendarFeed>('mexerica_calendar_feeds')

let indexes: Promise<unknown> | null = null

export function feedsReady(): Promise<unknown> {
  indexes ??= Promise.all([
    calendarFeeds().createIndex({ teamId: 1, userId: 1, urlHash: 1 }, { unique: true }),
    calendarFeeds().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const feedContext = (feed: Pick<CalendarFeed, '_id'>) => `feed:${feed._id.toHexString()}:url`
