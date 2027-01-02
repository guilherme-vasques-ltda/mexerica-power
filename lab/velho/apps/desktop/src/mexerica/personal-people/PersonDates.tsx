import { CalendarHeart, Plus, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { nextDate, validDate } from './dates'
import { formatDay, MONTHS } from './labels'

import type { NamedDate } from './contract'

export function PersonDates({
  dates,
  today,
  onChange,
}: {
  dates: NamedDate[]
  today: string
  onChange: (dates: NamedDate[]) => void
}) {
  const patchDate = (id: string, next: Partial<NamedDate>) =>
    onChange(dates.map((date) => (date.id === id ? { ...date, ...next } : date)))

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
        <CalendarHeart className="size-4" aria-hidden />
        {t('Dates')}
      </legend>
      {dates.map((date) => {
        const next = validDate(date) ? nextDate(date, today) : null

        return (
          <div
            key={date.id}
            className="flex flex-wrap items-end gap-2 rounded-md border border-main p-2"
          >
            <label className="flex min-w-[140px] flex-1 flex-col gap-1 text-[11.5px] text-secondary">
              {t('What')}
              <input
                className={`${fieldClass} h-8`}
                value={date.label}
                maxLength={80}
                onChange={(event) => patchDate(date.id, { label: event.target.value })}
              />
            </label>
            <label className="flex w-16 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Day')}
              <input
                className={`${fieldClass} h-8`}
                inputMode="numeric"
                value={String(date.day || '')}
                aria-invalid={!validDate(date)}
                onChange={(event) =>
                  patchDate(date.id, { day: Number(event.target.value.replace(/\D/gu, '')) })
                }
              />
            </label>
            <div className="flex w-36 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Month')}
              <AppSelect
                size="sm"
                ariaLabel={t('Month')}
                value={String(date.month)}
                options={MONTHS()}
                onValueChange={(value) => patchDate(date.id, { month: Number(value) })}
              />
            </div>
            <label className="flex w-20 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Year (optional)')}
              <input
                className={`${fieldClass} h-8`}
                inputMode="numeric"
                value={date.year === null ? '' : String(date.year)}
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/gu, '').slice(0, 4)

                  patchDate(date.id, { year: digits ? Number(digits) : null })
                }}
              />
            </label>
            <IconButton
              label={t('Remove date')}
              icon={<Trash2 aria-hidden />}
              onClick={() => onChange(dates.filter((row) => row.id !== date.id))}
            />
            <p className="w-full text-[11.5px] text-tertiary" aria-live="polite">
              {next
                ? next.turns === null
                  ? t('Next: {date}', { date: formatDay(next.date) })
                  : t('Next: {date} · {years} years', {
                      date: formatDay(next.date),
                      years: next.turns,
                    })
                : t('This date does not exist.')}
            </p>
          </div>
        )
      })}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={dates.length >= 20}
        onClick={() =>
          onChange([
            ...dates,
            { id: crypto.randomUUID(), label: t('Birthday'), month: 1, day: 1, year: null },
          ])
        }
      >
        <Plus className="size-4" aria-hidden />
        {t('Add date')}
      </Button>
    </fieldset>
  )
}
