import { useEffect } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { useAccountCalendars } from '../agendas/use-agendas'

type Where = { accountId: string; calendarId: string }

/** The account and the calendar a new event goes to: only calendars the person can write to. */
export function WhereToCreate({
  teamId,
  accounts,
  value,
  disabled,
  onChange,
}: {
  teamId: string
  accounts: { id: string; name: string }[]
  value: Where
  disabled: boolean
  onChange: (next: Where) => void
}) {
  const calendars = useAccountCalendars(teamId, value.accountId, value.accountId !== '').data
  const writable = (calendars ?? []).filter(
    ({ accessRole }) => accessRole === 'owner' || accessRole === 'writer',
  )
  const fallback = writable.find(({ primary }) => primary)?.id ?? writable.at(0)?.id ?? ''

  useEffect(() => {
    if (!value.calendarId && fallback) onChange({ ...value, calendarId: fallback })
  }, [fallback, value, onChange])

  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="block text-sm text-main">
        <span className="mb-1.5 block">{t('Account')}</span>
        <AppSelect
          value={value.accountId}
          disabled={disabled || accounts.length < 2}
          options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={(accountId) => onChange({ accountId, calendarId: '' })}
        />
      </label>
      <label className="block text-sm text-main">
        <span className="mb-1.5 block">{t('Calendar')}</span>
        <AppSelect
          value={value.calendarId}
          disabled={disabled || writable.length === 0}
          placeholder={calendars ? t('No calendar you can edit') : t('Loading…')}
          options={writable.map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={(calendarId) => onChange({ ...value, calendarId })}
        />
      </label>
    </div>
  )
}
