import { Cloud } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import { useCloudWorkStatus } from './cloud-work'

import type { CloudAvailability } from './cloud-work'

type Props = { teamId: string } & (
  | { projectId?: undefined; onOpen?: undefined }
  | { projectId: string; onOpen: (sessionId: string) => void }
)

function availabilityMessage(availability: CloudAvailability) {
  if (availability.available) return t('Cloud computers can accept a new task now.')

  return {
    off: t('Cloud computers are unavailable here.'),
    no_plan: t('This team’s plan has no cloud computer hours.'),
    no_hours: t('This team has used its cloud computer hours for this month.'),
    busy: t('All cloud computers this team can use are busy. Try again later.'),
  }[availability.reason]
}

function remainingHours(availability: CloudAvailability) {
  const hours = Math.floor(availability.hoursLeft * 10) / 10

  if (hours <= 0) return undefined
  const formatted = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'hour',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(hours)

  return t('{hours} left this month', { hours: formatted })
}

export function CloudWorkStatus({ teamId, projectId, onOpen }: Props) {
  const status = useCloudWorkStatus(teamId, projectId)
  const confirmed = status.isError ? undefined : (status.data ?? undefined)
  const availability = confirmed?.availability

  // An older server has no cloud status route, so its composer and Projects stay as they were.
  if (status.data === null || (!status.data && !status.isLoading && !status.isError)) return null
  if (
    !projectId &&
    (status.isLoading || (availability?.available === false && availability.reason === 'off'))
  )
    return null
  const message = availability
    ? availabilityMessage(availability)
    : t('Could not check cloud computers.')
  const work = confirmed?.work ?? []
  const hours = availability && remainingHours(availability)

  return (
    <section className="min-w-0 px-3 py-2 text-xs text-secondary" aria-label={t('Cloud computers')}>
      <p className="flex flex-wrap items-center gap-2" role="status">
        <Cloud aria-hidden className="size-3.5 shrink-0 text-primary" />
        <span>{status.isLoading ? t('Loading…') : message}</span>
        {hours && <span>{hours}</span>}
        {status.isError && (
          <Button size="xs" variant="ghost" onClick={() => void status.refetch()}>
            {t('Try again')}
          </Button>
        )}
      </p>
      {projectId && status.isSuccess && work.length === 0 && (
        <p className="mt-1">{t('None of your tasks in this project are on a cloud computer.')}</p>
      )}
      {onOpen && work.length > 0 && (
        <ul className="mt-1 max-h-32 space-y-1 overflow-auto">
          {work.map(({ sessionId, title, online }) => (
            <li key={sessionId} className="flex items-center justify-between gap-2">
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onOpen(sessionId)}
                className="min-w-0"
              >
                <span className="truncate">{title || t('Untitled')}</span>
              </Button>
              <span className="shrink-0">{online ? t('Online') : t('Offline')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
