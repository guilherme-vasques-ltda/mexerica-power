// Calendly booking notices (MEP-1287), shown as system notifications. The Desktop asks every two
// minutes; a server from before them, or with Calendly off, answers 404 and nothing is shown.
// Each notice is shown once, then marked seen, so another computer does not show it again.
import { Notification } from 'electron'

import { parseCalendlyNotices } from '../../shared/mexerica/calendly.ts'
import { call } from '../atlas/client'
import { openAppPath } from '../main/deep-links'
import { activeLocaleCode, t } from '../main/i18n'

import type { CalendlyNotice } from '../../shared/mexerica/calendly.ts'

const FIRST_MS = 45_000
const EVERY_MS = 2 * 60_000
const live = new Set<Notification>()

/** "Fri, Dec 20, 2:00 PM" in the app's language, at the Calendly account's time zone. */
export function noticeTime(iso: string, locale: string, timezone: string | null): string {
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }

  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: timezone ?? undefined }).format(
      new Date(iso),
    )
  } catch {
    return new Intl.DateTimeFormat(locale, options).format(new Date(iso))
  }
}

export function noticeText(notice: CalendlyNotice, locale: string) {
  const when = noticeTime(notice.start, locale, notice.timezone)
  const moved = notice.previousStart
    ? `${noticeTime(notice.previousStart, locale, notice.timezone)} → ${when}`
    : when
  const title =
    notice.kind === 'booked'
      ? t('New Calendly booking')
      : notice.kind === 'canceled'
        ? t('Calendly booking canceled')
        : t('Calendly booking rescheduled')

  return { title, body: [notice.guest, notice.eventName, moved].filter(Boolean).join(' · ') }
}

function show(notice: CalendlyNotice): boolean {
  if (!Notification.isSupported()) return false
  const n = new Notification(noticeText(notice, activeLocaleCode()))

  live.add(n)
  n.on('close', () => live.delete(n))
  n.on('click', () => {
    live.delete(n)
    void openAppPath(`/teams/${encodeURIComponent(notice.teamId)}/agents`)
  })
  n.show()

  return true
}

export async function announceCalendlyNotices(): Promise<void> {
  let notices: CalendlyNotice[]

  try {
    notices = parseCalendlyNotices(await call('GET', '/mexerica-calendly/notices'))
  } catch {
    // Signed out, an old server, or Calendly off: nothing to tell.
    return
  }
  const ids = notices.filter(show).map(({ id }) => id)

  if (ids.length > 0)
    await call('POST', '/mexerica-calendly/notices/seen', { ids }, { retry: false }).catch(() => {})
}

/** Starts the check every two minutes; returns a stop function. */
export function startCalendlyNotices(): () => void {
  const first = setTimeout(() => void announceCalendlyNotices(), FIRST_MS)
  const timer = setInterval(() => void announceCalendlyNotices(), EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
