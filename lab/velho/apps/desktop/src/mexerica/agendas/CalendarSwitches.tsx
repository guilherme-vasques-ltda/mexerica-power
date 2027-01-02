import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useAccountCalendars, useUpdateGoogleCalendarAccount } from './use-agendas'

import type { GoogleCalendarAccount } from '../../../shared/mexerica/google-calendar'

/** The account's calendars, each with whether the Bots may read it. */
export function CalendarSwitches({
  teamId,
  account,
  preferenceOnly,
}: {
  teamId: string
  account: GoogleCalendarAccount
  preferenceOnly: boolean
}) {
  const calendars = useAccountCalendars(teamId, account.id, account.status === 'active')
  const update = useUpdateGoogleCalendarAccount(teamId)
  const hidden = new Set(account.hiddenCalendarIds)

  if (account.status !== 'active') return null
  if (calendars.isPending) {
    return <p className="px-1 text-[12px] text-tertiary">{t('Loading…')}</p>
  }
  if (!calendars.data || calendars.data.length === 0) {
    return <p className="px-1 text-[12px] text-tertiary">{t('No calendars found.')}</p>
  }

  const labels = preferenceOnly
    ? {
        heading: t('Calendar visibility after authorization'),
        shown: t('Show after authorization'),
        hidden: t('Keep hidden'),
        toggle: (name: string) => t('Show {name} to Bots after authorization', { name }),
      }
    : {
        heading: t('Calendars the Bots can see'),
        shown: t('Can see'),
        hidden: t('Hidden from Bots'),
        toggle: (name: string) => t('The Bot can see {name}', { name }),
      }

  return (
    <div className="space-y-1.5">
      <h4 className="text-[12.5px] font-medium text-main">{labels.heading}</h4>
      <ul className="space-y-1">
        {calendars.data.map((calendar) => (
          <li key={calendar.id} className="flex items-center gap-2 py-1">
            <span
              aria-hidden
              className="h-2.5 w-2.5 flex-none rounded-full bg-line-control"
              style={calendar.color ? { backgroundColor: calendar.color } : undefined}
            />
            <span className="min-w-0 flex-1 truncate text-[13px] text-main">
              {calendar.name}
              {calendar.primary && (
                <span className="ml-1.5 text-[11px] text-tertiary">{t('Main')}</span>
              )}
            </span>
            <span
              className={
                hidden.has(calendar.id) ? 'text-[12px] text-tertiary' : 'text-[12px] text-main'
              }
            >
              {hidden.has(calendar.id) ? labels.hidden : labels.shown}
            </span>
            <Switch
              label={labels.toggle(calendar.name)}
              checked={!hidden.has(calendar.id)}
              disabled={update.isPending}
              onChange={(visible) => {
                const next = visible
                  ? account.hiddenCalendarIds.filter((id) => id !== calendar.id)
                  : [...account.hiddenCalendarIds, calendar.id]

                update.mutate({ id: account.id, change: { hiddenCalendarIds: next } })
              }}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
