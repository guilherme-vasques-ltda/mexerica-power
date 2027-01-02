import { useMemo, useState } from 'react'

import {
  computeNotesInsights,
  MIN_MEETINGS_FOR_WEEKDAY,
} from '../../../../../packages/personal-areas/src/insights'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { InsightsRange } from '../../../../../packages/personal-areas/src/insights'
import type { NoteSummary } from '../personal-notes/contract'

const RANGES: readonly { id: InsightsRange; label: () => string }[] = [
  { id: '7d', label: () => t('7 days') },
  { id: '30d', label: () => t('30 days') },
  { id: 'all', label: () => t('All time') },
]

/** Monday first, named by the app's language (1 January 2001 was a Monday). */
const weekdays = () =>
  Array.from({ length: 7 }, (_, index) =>
    new Date(Date.UTC(2001, 0, 1 + index)).toLocaleDateString(locale, {
      weekday: 'short',
      timeZone: 'UTC',
    }),
  )

/** Personal activity computed on this device from the person's own active notes. */
export function NotesInsightsPanel({ notes }: { notes: readonly NoteSummary[] }) {
  const [range, setRange] = useState<InsightsRange>('30d')
  const insights = useMemo(() => computeNotesInsights(notes, range), [notes, range])
  const days = useMemo(() => weekdays(), [])
  const maxDay = insights.weekdayCounts ? Math.max(1, ...insights.weekdayCounts) : 1
  const rows = [
    { label: t('Meetings'), value: String(insights.meetingsCount) },
    { label: t('Notes'), value: String(insights.notesCount) },
    { label: t('Days with notes'), value: String(insights.activeDays) },
    {
      label: t('Typical meeting'),
      value:
        insights.medianDurationMinutes === null
          ? t('No duration yet')
          : t('{minutes} min', { minutes: insights.medianDurationMinutes }),
    },
  ]

  return (
    <section
      aria-labelledby="notes-insights-title"
      className="w-full max-w-[560px] space-y-4 self-center rounded-xl border border-main bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="notes-insights-title" className="text-[14px] font-semibold text-main">
          {t('Summary')}
        </h2>
        <div className="flex gap-1" role="group" aria-label={t('Time range')}>
          {RANGES.map((entry) => (
            <Button
              key={entry.id}
              size="xs"
              variant={range === entry.id ? 'secondary' : 'ghost'}
              aria-pressed={range === entry.id}
              onClick={() => setRange(entry.id)}
            >
              {entry.label()}
            </Button>
          ))}
        </div>
      </header>

      <dl className="divide-y divide-line-control/60 text-[13px]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-secondary">{row.label}</dt>
            <dd className="font-medium tabular-nums text-main">{row.value}</dd>
          </div>
        ))}
      </dl>

      {insights.weekdayCounts ? (
        <figure className="space-y-2">
          <figcaption className="text-[12px] text-secondary">{t('Meetings by weekday')}</figcaption>
          <ol className="grid grid-cols-7 gap-2">
            {insights.weekdayCounts.map((count, index) => (
              <li
                key={index}
                className="flex flex-col items-center gap-1"
                aria-label={`${days[index]}: ${String(count)}`}
              >
                <div
                  className="flex h-20 w-full flex-col items-center justify-end gap-1"
                  aria-hidden
                >
                  <span className="text-[11px] font-medium tabular-nums text-secondary">
                    {count > 0 ? count : ''}
                  </span>
                  <div
                    className="w-full rounded-sm bg-action-primary"
                    style={{
                      height: `${String(count === 0 ? 0 : Math.max(4, Math.round((count / maxDay) * 64)))}px`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-tertiary" aria-hidden>
                  {days[index]}
                </span>
              </li>
            ))}
          </ol>
        </figure>
      ) : (
        <p className="text-[12px] text-tertiary">
          {t('Weekday patterns appear after at least {count} saved meetings in this range.', {
            count: MIN_MEETINGS_FOR_WEEKDAY,
          })}
        </p>
      )}

      <p className="text-[12px] text-tertiary">
        {t('Counted on this device from your own notes. Archived notes are left out.')}
      </p>
    </section>
  )
}
