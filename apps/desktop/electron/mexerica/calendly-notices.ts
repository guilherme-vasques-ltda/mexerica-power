// Calendly booking notices (MEP-1287), shown as system notifications. The Desktop asks every two
// minutes; a server from before them, or with Calendly off, answers 404 and nothing is shown.
// Each notice is shown once, then marked seen, so another computer does not show it again.
import { Notification } from 'electron'

import { parseCalendlyNotices } from '../../shared/mexerica/calendly.ts'
import { formatClock, systemHourCycle } from '../../shared/mexerica/clock-format.ts'
import { call } from '../atlas/client.ts'
import { openAppPath } from '../main/deep-links.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'

import { clockSettings } from './clock-format.ts'
import { openNotice } from './notice-gate.ts'
import { refreshNoticeSilence } from './notice-silence.ts'

import type { CalendlyNotice } from '../../shared/mexerica/calendly.ts'
import type { ClockSettings } from '../../shared/mexerica/clock-format.ts'

const FIRST_MS = 45_000
const EVERY_MS = 2 * 60_000
const live = new Set<Notification>()

/** "Fri, Dec 20, 2:00 PM" in the app's language, at the Calendly account's time zone. */
export function noticeTime(
  iso: string,
  locale: string,
  timezone: string | null,
  clock: ClockSettings,
): string {
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }

  try {
    return formatClock(iso, locale, clock, { ...options, timeZone: timezone ?? undefined })
  } catch {
    return formatClock(iso, locale, clock, options)
  }
}

export function noticeText(
  notice: CalendlyNotice,
  locale: string,
  clock: ClockSettings = { format: 'system', system: systemHourCycle() },
) {
  const when = noticeTime(notice.start, locale, notice.timezone, clock)
  const moved = notice.previousStart
    ? `${noticeTime(notice.previousStart, locale, notice.timezone, clock)} → ${when}`
    : when
  const title =
    notice.kind === 'booked'
      ? t('New Calendly booking')
      : notice.kind === 'canceled'
        ? t('Calendly booking canceled')
        : t('Calendly booking rescheduled')

  return { title, body: [notice.guest, notice.eventName, moved].filter(Boolean).join(' · ') }
}

function show(notice: CalendlyNotice, clock: ClockSettings): boolean {
  if (!Notification.isSupported()) return false
  const n = openNotice('other', noticeText(notice, activeLocaleCode(), clock))

  // Silenced: marked seen all the same, so it does not pour in when the silence ends.
  if (!n) return true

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
  if (notices.length === 0) return
  const [clock] = await Promise.all([clockSettings(), refreshNoticeSilence()])
  const ids = notices.filter((notice) => show(notice, clock)).map(({ id }) => id)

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
