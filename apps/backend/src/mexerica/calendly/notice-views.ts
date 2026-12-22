// What a booking notice says on the phone and what the computer reads of it.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'
import { createNoticePush } from '@/mexerica/notice-push'
import { pushTemplate } from '@/mexerica/push-copy'

import { calendlyNotices, ready } from './store'

import type { NoticeSender } from './notices'
import type { CalendlyNotice, CalendlyNoticeKind } from './store'
import type { PhoneNotice } from '@/mexerica/notice-push'

export const CALENDLY_PUSH_KIND = 'mexerica-calendly'

function noticeDate(value: string | null): Date | null {
  if (!value) return null
  const date = new Date(value)

  return Number.isFinite(date.getTime()) ? date : null
}

/** "sex., 20 de dez., 14:00" in the person's language and the account's time zone. */
export function noticeTime(iso: string, language: string | null, timezone: string | null) {
  const date = noticeDate(iso)

  if (!date) return ''
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }

  try {
    return new Intl.DateTimeFormat(language ?? 'en', {
      ...options,
      timeZone: timezone ?? 'UTC',
    }).format(date)
  } catch {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(date)
  }
}

const TITLE: Record<CalendlyNoticeKind, string> = {
  booked: 'calendlyBooked',
  canceled: 'calendlyCanceled',
  rescheduled: 'calendlyRescheduled',
}

function noticeWhen(notice: CalendlyNotice, language: string | null) {
  const when = noticeTime(notice.start, language, notice.timezone)

  return notice.previousStart
    ? `${noticeTime(notice.previousStart, language, notice.timezone)} → ${when}`
    : when
}

/** The phone notice's title and line, worded in `language`. */
export function noticeAlert(notice: CalendlyNotice, language: string | null) {
  return {
    title: pushTemplate(language, TITLE[notice.kind]),
    body: [notice.guest, notice.eventName, noticeWhen(notice, language)]
      .filter(Boolean)
      .join(' · '),
  }
}

export function phoneNotice(notice: CalendlyNotice): PhoneNotice {
  return {
    kind: CALENDLY_PUSH_KIND,
    about: 'other',
    teamId: notice.teamId,
    key: `calendly:${notice._id.toHexString()}`,
    alert: (language) => noticeAlert(notice, language),
    clock: (language) => {
      const start = noticeDate(notice.start)
      const before = noticeDate(notice.previousStart)

      if (!start || (notice.previousStart && !before)) return
      const clock = JSON.stringify({
        start: start.toISOString(),
        before: before?.toISOString() ?? null,
        zone: notice.timezone ?? 'UTC',
        language,
        time: noticeWhen(notice, language),
      })

      if (Buffer.byteLength(clock) <= 700) return clock
    },
  }
}

let push: ReturnType<typeof createNoticePush> | null = null

/** Sends the phone notice; a failure there never fails the delivery. */
export const sendPhoneNotice: NoticeSender = async (_row, notice) => {
  push ??= createNoticePush()
  try {
    await push(notice.userId, phoneNotice(notice))
  } catch (error) {
    logError('mexerica.calendly.push_failed', error)
  }
}

export type NoticeView = {
  id: string
  teamId: string
  accountId: string
  kind: CalendlyNoticeKind
  guest: string
  eventName: string
  start: string
  previousStart: string | null
  timezone: string | null
}

/** The person's notices the computer has not shown yet, oldest first. */
export async function unseenNotices(userId: string): Promise<NoticeView[]> {
  await ready()
  const rows = await calendlyNotices()
    .find({ userId, seen: false, expiresAt: { $gt: new Date() } })
    .sort({ createdAt: 1 })
    .limit(50)
    .toArray()

  return rows.map((row) => ({
    id: row._id.toHexString(),
    teamId: row.teamId,
    accountId: row.accountId,
    kind: row.kind,
    guest: row.guest,
    eventName: row.eventName,
    start: row.start,
    previousStart: row.previousStart,
    timezone: row.timezone,
  }))
}

export async function markNoticesSeen(userId: string, ids: string[]): Promise<void> {
  const valid = ids.filter((id) => /^[a-f0-9]{24}$/u.test(id)).map((id) => new ObjectId(id))

  if (valid.length === 0) return
  await calendlyNotices().updateMany({ userId, _id: { $in: valid } }, { $set: { seen: true } })
}
