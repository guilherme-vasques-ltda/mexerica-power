import { Check, Plus, Repeat, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { nextRoutine } from './dates'
import { formatDay, UNITS } from './labels'

import type { Routine } from './contract'

export function PersonRoutines({
  routines,
  today,
  onChange,
}: {
  routines: Routine[]
  today: string
  onChange: (routines: Routine[]) => void
}) {
  const patchRoutine = (id: string, next: Partial<Routine>) =>
    onChange(routines.map((routine) => (routine.id === id ? { ...routine, ...next } : routine)))

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
        <Repeat className="size-4" aria-hidden />
        {t('Routines')}
      </legend>
      {routines.map((routine) => {
        const next = nextRoutine(routine, today)

        return (
          <div
            key={routine.id}
            className="flex flex-wrap items-end gap-2 rounded-md border border-main p-2"
          >
            <label className="flex min-w-[140px] flex-1 flex-col gap-1 text-[11.5px] text-secondary">
              {t('What')}
              <input
                className={`${fieldClass} h-8`}
                value={routine.label}
                maxLength={80}
                onChange={(event) => patchRoutine(routine.id, { label: event.target.value })}
              />
            </label>
            <label className="flex w-16 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Every')}
              <input
                className={`${fieldClass} h-8`}
                inputMode="numeric"
                value={String(routine.every || '')}
                onChange={(event) =>
                  patchRoutine(routine.id, {
                    every: Math.min(365, Number(event.target.value.replace(/\D/gu, ''))),
                  })
                }
              />
            </label>
            <div className="flex w-28 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Unit')}
              <AppSelect
                size="sm"
                ariaLabel={t('Unit')}
                value={routine.unit}
                options={UNITS()}
                onValueChange={(value) =>
                  patchRoutine(routine.id, { unit: value as Routine['unit'] })
                }
              />
            </div>
            <label className="flex w-36 flex-col gap-1 text-[11.5px] text-secondary">
              {t('Starts on')}
              <input
                type="date"
                className={`${fieldClass} h-8`}
                value={routine.start}
                onChange={(event) => patchRoutine(routine.id, { start: event.target.value })}
              />
            </label>
            <div className="flex h-8 items-center gap-2 text-[11.5px] text-secondary">
              <Switch
                checked={routine.paused}
                label={t('Paused')}
                onChange={(paused) => patchRoutine(routine.id, { paused })}
              />
              {t('Paused')}
            </div>
            <IconButton
              label={t('Remove routine')}
              icon={<Trash2 aria-hidden />}
              onClick={() => onChange(routines.filter((row) => row.id !== routine.id))}
            />
            <div className="flex w-full items-center gap-2 text-[11.5px] text-tertiary">
              <span className="flex-1" aria-live="polite">
                {routine.paused
                  ? t('Paused · no next date')
                  : next
                    ? next.overdue
                      ? t('Overdue since {date}', { date: formatDay(next.date) })
                      : t('Next: {date}', { date: formatDay(next.date) })
                    : ''}
                {routine.lastDone
                  ? ` · ${t('Last done {date}', { date: formatDay(routine.lastDone) })}`
                  : ''}
              </span>
              <Button
                variant="secondary"
                size="xs"
                disabled={routine.paused}
                onClick={() => patchRoutine(routine.id, { lastDone: today })}
              >
                <Check className="size-3.5" aria-hidden />
                {t('Done today')}
              </Button>
            </div>
          </div>
        )
      })}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={routines.length >= 20}
        onClick={() =>
          onChange([
            ...routines,
            {
              id: crypto.randomUUID(),
              label: t('Get in touch'),
              unit: 'month',
              every: 1,
              start: today,
              lastDone: null,
              paused: false,
            },
          ])
        }
      >
        <Plus className="size-4" aria-hidden />
        {t('Add routine')}
      </Button>
    </fieldset>
  )
}
