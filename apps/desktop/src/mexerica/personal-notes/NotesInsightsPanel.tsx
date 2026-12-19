import { Award } from 'lucide-react'
import { useMemo, useState } from 'react'

import {
  computeNotesInsights,
  MIN_MEETINGS_FOR_WEEKDAY,
} from '../../../../../packages/personal-areas/src/insights'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type {
  InsightsBadgeId,
  InsightsRange,
} from '../../../../../packages/personal-areas/src/insights'
import type { NoteSummary } from '../personal-notes/contract'

const RANGES: readonly { id: InsightsRange; label: () => string }[] = [
  { id: '7d', label: () => t('7 days') },
  { id: '30d', label: () => t('30 days') },
  { id: 'all', label: () => t('All time') },
]

const WEEKDAYS = [
  () => t('Mon'),
  () => t('Tue'),
  () => t('Wed'),
  () => t('Thu'),
  () => t('Fri'),
  () => t('Sat'),
  () => t('Sun'),
]

const BADGE_LABELS: Record<InsightsBadgeId, () => string> = {
  first_meeting: () => t('First meeting'),
  five_meetings: () => t('5 meetings'),
  ten_notes: () => t('10 notes saved'),
  three_categories: () => t('3+ categories'),
  active_week: () => t('7 active days'),
}

/** Personal activity insights computed locally from the user's own active Notes summaries. */
export function NotesInsightsPanel({ notes }: { notes: readonly NoteSummary[] }) {
  const [range, setRange] = useState<InsightsRange>('30d')
  const insights = useMemo(() => computeNotesInsights(notes, range), [notes, range])
  const maxDay = insights.weekdayCounts ? Math.max(1, ...insights.weekdayCounts) : 1

  return (
    <section
      aria-label={t('Personal insights')}
      className="space-y-4 rounded-xl border border-main bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-main">{t('Your insights')}</h2>
          <p className="text-[12px] text-secondary">
            {t('Private summary from your notes and saved meetings.')}
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label={t('Time range')}>
          {RANGES.map((entry) => {
            const active = range === entry.id

            return (
              <Button
                key={entry.id}
                size="xs"
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                className={
                  active
                    ? 'rounded-full bg-action-primary text-inverse hover:bg-action-primary/90'
                    : 'rounded-full'
                }
                onClick={() => setRange(entry.id)}
              >
                {entry.label()}
              </Button>
            )
          })}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-main bg-surface-raised p-3">
          <div className="text-[20px] font-bold text-main">{insights.meetingsCount}</div>
          <div className="text-[11.5px] text-secondary">{t('Meetings')}</div>
        </div>
        <div className="rounded-lg border border-main bg-surface-raised p-3">
          <div className="text-[20px] font-bold text-main">{insights.notesCount}</div>
          <div className="text-[11.5px] text-secondary">{t('Notes')}</div>
        </div>
        <div className="rounded-lg border border-main bg-surface-raised p-3">
          <div className="text-[20px] font-bold text-main">{insights.activeDays}</div>
          <div className="text-[11.5px] text-secondary">{t('Active days')}</div>
        </div>
        <div className="rounded-lg border border-main bg-surface-raised p-3">
          <div className="text-[20px] font-bold text-main">
            {insights.medianDurationMinutes !== null
              ? `${String(insights.medianDurationMinutes)}m`
              : '—'}
          </div>
          <div className="text-[11.5px] text-secondary">{t('Median duration')}</div>
        </div>
      </div>

      {insights.weekdayCounts ? (
        <div className="space-y-2">
          <p className="text-[12px] font-medium text-secondary">{t('Meetings by weekday')}</p>
          <div className="grid h-20 grid-cols-7 items-end gap-2">
            {insights.weekdayCounts.map((count, index) => (
              <div key={index} className="flex h-full flex-col items-center justify-end gap-1">
                <div
                  className="w-full rounded-t bg-action-primary/85"
                  style={{
                    height: `${Math.max(count > 0 ? 12 : 4, Math.round((count / maxDay) * 100))}%`,
                  }}
                  aria-label={`${WEEKDAYS[index]!()}: ${String(count)}`}
                />
                <span className="text-[10.5px] text-tertiary">{WEEKDAYS[index]!()}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-[12px] text-tertiary">
          {t('Weekday patterns appear after at least {count} saved meetings in this range.', {
            count: MIN_MEETINGS_FOR_WEEKDAY,
          })}
        </p>
      )}

      {insights.badges.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {insights.badges.map((badge) => (
            <span
              key={badge}
              className="inline-flex items-center gap-1 rounded-full border border-line-control bg-surface-raised px-2.5 py-1 text-[11.5px] font-medium text-main"
            >
              <Award className="size-3.5 text-secondary" aria-hidden />
              {BADGE_LABELS[badge]()}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}
