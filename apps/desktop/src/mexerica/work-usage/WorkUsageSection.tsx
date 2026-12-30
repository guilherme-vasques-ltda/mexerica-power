import { useQuery } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { workUsageQuery } from './queries'

import type { WorkUsageReport } from './queries'

const MONTHS = 13

function monthOptions(now: Date) {
  const format = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })

  return Array.from({ length: MONTHS }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const month = String(date.getMonth() + 1).padStart(2, '0')

    return { value: `${String(date.getFullYear())}-${month}`, label: format.format(date) }
  })
}

function WorkCounts({ counts }: { counts: NonNullable<WorkUsageReport['counts']> }) {
  const number = new Intl.NumberFormat(locale)
  const n = (value: number) => number.format(value)

  return (
    <dl className="space-y-4">
      <div>
        <dt className="text-sm font-medium text-main">
          {t('Latest completions recorded in the month')}
        </dt>
        <dd className="mt-1 text-sm text-main">
          <span className="text-link">{n(counts.reportedDoneInMonth)}</span>
          {' · '}
          {t('{count} created before the month', { count: n(counts.fromBeforeMonth) })}
        </dd>
        <dd className="mt-1 text-xs text-secondary">
          {t('{count} with recorded help', { count: n(counts.helpRecorded) })}
          {' · '}
          {t('{count} with too little evidence about help', { count: n(counts.helpUnknown) })}
          {' · '}
          {t('{count} with unknown authorship', { count: n(counts.unknownAuthor) })}
        </dd>
      </div>
      <div>
        <dt className="text-sm font-medium text-main">
          {t('Work created in the month and complete today')}
        </dt>
        <dd className="mt-1 text-sm text-main">
          {counts.createdInMonth === 0
            ? t('No results')
            : t('{count} of {total}', {
                count: n(counts.createdInMonthDoneNow),
                total: n(counts.createdInMonth),
              })}
        </dd>
      </div>
    </dl>
  )
}

function WorkCost({ cost }: { cost: WorkUsageReport['cost'] }) {
  const number = new Intl.NumberFormat(locale)
  const currency = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'code',
    maximumFractionDigits: 4,
  })

  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium text-main">{t('Recorded usage cost')}</h3>
      <p className="text-sm text-main">
        {cost?.priced ? currency.format(cost.knownUsd) : t('No priced usage recorded')}
        {cost?.unpriced
          ? ` · ${t('Without a price ({count})', { count: number.format(cost.unpriced) })}`
          : null}
      </p>
      <p className="text-xs text-secondary">
        {t(
          'Only metered usage linked to your Agents appears here. Cost coverage is incomplete and savings are unavailable.',
        )}
      </p>
    </div>
  )
}

export function WorkUsageSection({ teamId, userId }: { teamId: string; userId: string }) {
  const heading = useId()
  const months = useMemo(() => monthOptions(new Date()), [])
  const [month, setMonth] = useState(months[0]?.value ?? '')
  const [agent, setAgent] = useState('all')
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const read = useQuery(
    workUsageQuery(teamId, userId, month, zone, agent === 'all' ? undefined : agent),
  )
  const data = read.isError ? undefined : read.data
  const options = [
    { value: 'all', label: t('All Bots') },
    { value: 'unknown', label: t('Unknown authorship') },
    ...(data?.bots.map((bot) => ({ value: bot.id, label: bot.label })) ?? []),
  ]

  return (
    <section className="space-y-4 pt-3" aria-labelledby={heading}>
      <h2 id={heading} className="text-base font-semibold text-main">
        {t('Recorded work and usage')}
      </h2>
      <div className="flex flex-wrap gap-3">
        <AppSelect ariaLabel={t('Month')} options={months} value={month} onValueChange={setMonth} />
        <AppSelect
          ariaLabel={t('Agent')}
          options={options}
          value={agent}
          onValueChange={setAgent}
          disabled={read.isPending}
        />
      </div>
      {read.isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-secondary">{t('Could not load usage.')}</p>
          <Button variant="secondary" size="sm" onClick={() => void read.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      ) : data === null ? (
        <p role="status" className="text-sm text-secondary">
          {t('Unavailable')}
        </p>
      ) : !data ? (
        <p role="status" className="text-sm text-secondary">
          {t('Loading…')}
        </p>
      ) : (
        <div aria-live="polite" className="space-y-4">
          <p className="text-xs text-secondary">
            {t('Conversation records as of {date} ({zone})', {
              date: clockLabel(data.asOf, { dateStyle: 'medium', timeStyle: 'short' }),
              zone: data.zone,
            })}
          </p>
          {data.counts ? (
            <WorkCounts counts={data.counts} />
          ) : (
            <p className="text-sm text-secondary">{t('Unavailable')}</p>
          )}
          <p className="text-xs text-secondary">
            {t(
              'Only work with a report counts. Later reports can change both counts. The available history cannot verify past monthly totals.',
            )}
          </p>
          <WorkCost cost={data.cost} />
        </div>
      )}
    </section>
  )
}
