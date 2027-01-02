// The words for a late check and for checks the server paused over unread notices.
import { t } from '../../i18n'

import { shortTime } from './labels'

import type {
  AutopilotScheduleEvent,
  AutopilotSettings,
  AutopilotUnreadDays,
  AutopilotUnreadLimit,
} from './contract'

export const lateText = (dueAt: string | undefined): string | null =>
  dueAt ? t('A check ran late. It was due {time}.', { time: shortTime(dueAt) }) : null

const unreadPauseText = (unread: number | undefined) =>
  unread === undefined
    ? t('Automatic checks are paused.')
    : t('Automatic checks paused: the latest notices were not opened. Unread: {count}.', {
        count: unread,
      })

export const pausedText = (settings: AutopilotSettings) => unreadPauseText(settings.pausedUnread)

export function scheduleEventText({ event, dueAt, unread }: AutopilotScheduleEvent): string {
  if (event === 'resumed') return t('Automatic checks resumed.')
  if (event === 'paused_unread') return unreadPauseText(unread)
  if (event === 'review_kept') return t('You chose to keep the automatic checks.')
  if (event === 'review_paused') return t('You chose to pause the automatic checks.')

  return lateText(dueAt) ?? t('A check ran late.')
}

export const unreadLimitLabel = (limit: AutopilotUnreadLimit) =>
  limit === 0 ? t('Never pause over unread notices') : t('Unread limit: {count}', { count: limit })

export function unreadDaysLabel(days: AutopilotUnreadDays): string {
  if (days === 1) return t('Unread for 1 day')
  if (days === 3) return t('Unread for 3 days')

  return t('Unread for 7 days')
}
