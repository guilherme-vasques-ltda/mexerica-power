// Calendars followed by link (MEP-1074): the person pastes an iCal/ICS link (webcal included) and
// a name; the app and their Bots read its events. Read only: the link is never written to.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { readFailure } from '../freshness'
import { sealAvailable, openCalendar, sealCalendar } from '../seal'
import { sha256 } from '../store'

import { feedUrl, fetchFeed, urlHint } from './fetch'
import { eventsInWindow } from './ics'
import { calendarFeeds, feedContext, feedsReady } from './store'

import type { SourceReading } from '../freshness'
import type { FeedFetchDeps } from './fetch'
import type { CalendarFeed } from './store'

export const MAX_FEEDS = 20
const CACHE_MS = 5 * 60_000
const CACHE_ENTRIES = 100

export type FeedOwner = { teamId: string; userId: string; membership: number }

export type CalendarFeedView = {
  id: string
  name: string
  urlHint: string
  status: 'ok' | 'error'
  lastCheckedAt: string | null
  createdAt: string
}

export type FeedEventView = {
  id: string
  source: 'feed'
  feedId: string
  calendarName: string
  title: string
  start: string
  end: string
  allDay: boolean
  location: string | null
  attendees: []
  recurring: boolean
  canEdit: false
  htmlLink: null
}

/** Whether people on this server may follow calendars by link now. */
export function feedsAvailable(settings = config.mexericaGoogleCalendar): boolean {
  return settings.feedsEnabled && sealAvailable(settings)
}

export function requireFeeds() {
  if (!feedsAvailable()) {
    throw new AppError(404, 'calendar_feeds_unavailable', 'Calendars by link are not available')
  }
}

const view = (feed: CalendarFeed): CalendarFeedView => ({
  id: feed._id.toHexString(),
  name: feed.name,
  urlHint: feed.urlHint,
  status: feed.status,
  lastCheckedAt: feed.lastCheckedAt?.toISOString() ?? null,
  createdAt: feed.createdAt.toISOString(),
})

const notFound = () => new AppError(404, 'calendar_feed_not_found', 'Calendar not found')

function feedId(raw: string): ObjectId {
  if (!ObjectId.isValid(raw) || new ObjectId(raw).toHexString() !== raw) throw notFound()

  return new ObjectId(raw)
}

export async function listFeeds(owner: FeedOwner): Promise<CalendarFeedView[]> {
  await feedsReady()

  return (await calendarFeeds().find(owner).sort({ createdAt: 1 }).toArray()).map(view)
}

/** Adds a link after reading it once, so a wrong or private link is refused at once. */
export async function addFeed(
  owner: FeedOwner,
  input: { name: string; url: string },
  deps: FeedFetchDeps & { now?: () => number } = {},
): Promise<CalendarFeedView> {
  requireFeeds()
  await feedsReady()
  const url = feedUrl(input.url).toString()
  const urlHash = sha256(url)

  if ((await calendarFeeds().countDocuments(owner)) >= MAX_FEEDS) {
    throw new AppError(409, 'feed_limit', `Up to ${String(MAX_FEEDS)} calendars by link`)
  }
  if (await calendarFeeds().findOne({ ...owner, urlHash }, { projection: { _id: 1 } })) {
    throw new AppError(409, 'feed_duplicate', 'This calendar was already added')
  }
  const startedAt = deps.now?.() ?? Date.now()
  const text = await fetchFeed(url, deps)
  const now = new Date(deps.now?.() ?? Date.now())
  const _id = new ObjectId()
  const feed: CalendarFeed = {
    _id,
    ...owner,
    name: input.name.trim(),
    url: sealCalendar(url, feedContext({ _id })),
    urlHash,
    urlHint: urlHint(new URL(url), urlHash),
    status: 'ok',
    lastCheckedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await calendarFeeds().insertOne(feed)
  } catch {
    throw new AppError(409, 'feed_duplicate', 'This calendar was already added')
  }
  remember(feed, text, startedAt)

  return view(feed)
}

export async function renameFeed(owner: FeedOwner, id: string, name: string) {
  const updated = await calendarFeeds().findOneAndUpdate(
    { _id: feedId(id), ...owner },
    { $set: { name: name.trim(), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return view(updated)
}

export async function deleteFeed(owner: FeedOwner, id: string): Promise<{ deleted: true }> {
  const _id = feedId(id)
  const removed = await calendarFeeds().deleteOne({ _id, ...owner })

  if (removed.deletedCount === 0) throw notFound()
  cache.delete(id)

  return { deleted: true }
}

/** Erasure and departures: the links go with the team, the account or the entry. */
export async function eraseFeedsWhere(filter: {
  teamId?: string
  userId?: string
  membership?: { $ne: number }
}) {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await feedsReady()
  for (const feed of await calendarFeeds()
    .find(filter, { projection: { _id: 1 } })
    .toArray())
    cache.delete(feed._id.toHexString())
  await calendarFeeds().deleteMany(filter)
}

// The text of each link read in the last five minutes, so a conversation does not download it
// again on every question. Kept in memory only, by feed and its last change.
const cache = new Map<string, { key: number; at: number; text: string }>()

function remember(feed: CalendarFeed, text: string, at: number) {
  if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value!)
  cache.set(feed._id.toHexString(), { key: feed.updatedAt.getTime(), at, text })
}

/** The text behind the link and when the read that brought it started. */
async function feedText(feed: CalendarFeed, deps: FeedFetchDeps, now: number) {
  const hit = cache.get(feed._id.toHexString())

  if (hit && hit.key === feed.updatedAt.getTime() && now - hit.at < CACHE_MS) return hit
  const text = await fetchFeed(openCalendar(feed.url, feedContext(feed)), deps)

  remember(feed, text, now)

  return { text, at: now }
}

/** A stable id for one occurrence, without exposing the calendar's own ids. */
const occurrenceKey = (event: { uid: string; start: string }) =>
  sha256(`${event.uid}|${event.start}`).slice(0, 16)

export type FeedSource = {
  kind: 'feed'
  id: string
  name: string
  status: 'complete' | 'partial' | 'unavailable'
} & SourceReading

/** Every linked calendar's events in the window; one that fails is reported, never skipped. */
export async function feedEvents(
  owner: FeedOwner,
  window: { from: string; to: string },
  deps: FeedFetchDeps & { now?: () => number } = {},
  only?: (feed: CalendarFeed) => Promise<boolean>,
): Promise<{ events: FeedEventView[]; sources: FeedSource[] }> {
  if (!feedsAvailable()) return { events: [], sources: [] }
  await feedsReady()
  const now = deps.now?.() ?? Date.now()
  const events: FeedEventView[] = []
  const sources: FeedSource[] = []
  const range = { from: Date.parse(window.from), to: Date.parse(window.to) }

  for (const feed of await calendarFeeds()
    .find(owner)
    .sort({ createdAt: 1 })
    .limit(MAX_FEEDS)
    .toArray()) {
    if (only && !(await only(feed))) continue
    const id = feed._id.toHexString()
    let status: FeedSource['status'] = 'complete'
    let reading: SourceReading

    try {
      const { text, at } = await feedText(feed, deps, deps.now?.() ?? Date.now())
      const read = eventsInWindow(text, range, 1000)

      reading = { readAt: new Date(at).toISOString() }

      if (read.truncated) status = 'partial'
      events.push(
        ...read.events.map((event) => ({
          id: `${id}:${occurrenceKey(event)}`,
          source: 'feed' as const,
          feedId: id,
          calendarName: feed.name,
          title: event.title,
          start: event.start,
          end: event.end,
          allDay: event.allDay,
          location: event.location,
          attendees: [] as [],
          recurring: event.recurring,
          canEdit: false as const,
          htmlLink: null,
        })),
      )
    } catch (error) {
      status = 'unavailable'
      reading = { reason: readFailure(error) }
    }
    sources.push({ kind: 'feed', id, name: feed.name, status, ...reading })
    const healthy = status === 'unavailable' ? 'error' : 'ok'

    if (
      healthy !== feed.status ||
      !feed.lastCheckedAt ||
      now - feed.lastCheckedAt.getTime() > CACHE_MS
    ) {
      await calendarFeeds()
        .updateOne({ _id: feed._id }, { $set: { status: healthy, lastCheckedAt: new Date(now) } })
        .catch(() => undefined)
    }
  }

  return { events, sources }
}
