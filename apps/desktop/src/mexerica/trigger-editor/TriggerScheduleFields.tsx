import { useId, useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { buildCron, pad2, parseCron, WEEKDAYS } from '../../views/triggers/cron'
import { viewerTimeZone, zoneLabel } from '../../views/triggers/cronTime'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { previewSchedule } from './editorState'
import { TriggerTimeFields } from './TriggerTimeFields'

const scheduleModes = [
  { value: 'at-time', label: t('At a set time') },
  { value: 'custom', label: t('Cron expression') },
]

const timeZones = Intl.supportedValuesOf('timeZone')
const shortDay = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
const fullDay = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
const weekdays = WEEKDAYS.map(({ value }) => {
  const day = Date.UTC(2026, 0, 4 + value)

  return { value, short: shortDay.format(day), full: fullDay.format(day) }
})

export function TriggerScheduleFields({
  expression,
  zone,
  expiry,
  expiryFieldId,
  scheduleChanged,
  onChange,
  invalid,
  weekly = false,
}: {
  expression: string
  zone: string
  expiry?: Date
  expiryFieldId?: string
  scheduleChanged?: boolean
  onChange: (expression: string, zone: string) => void
  invalid: boolean
  weekly?: boolean
}) {
  useClockPresentation()
  const initial = parseCron(expression)
  const [simple, setSimple] = useState(initial.kind === 'at-time')
  const zoneId = useId()
  const timeId = useId()
  const localZone = viewerTimeZone()
  const zones = useMemo(() => {
    const instant = new Date()

    return Array.from(new Set([zone, localZone, 'UTC', ...timeZones]), (value) => ({
      value,
      label: zoneLabel(value, instant),
    }))
  }, [zone, localZone])
  const now = new Date()
  const preview = previewSchedule(expression, zone, now, expiry)
  const conflict = scheduleChanged ? preview.conflict : undefined
  const at = initial.kind === 'at-time' ? initial : undefined
  const dateTime = (instant: Date) =>
    clockLabel(instant, { dateStyle: 'medium', timeStyle: 'short' })

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {!weekly && (
          <div className="space-y-1">
            <p className="text-secondary">{t('Schedule')}</p>
            <AppSelect
              value={simple ? 'at-time' : 'custom'}
              ariaLabel={t('Schedule')}
              options={scheduleModes}
              onValueChange={(value) => {
                setSimple(value === 'at-time')
                if (value === 'at-time' && !at) onChange('0 9 * * *', zone)
              }}
            />
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor={zoneId} className="text-secondary">
            {t('Schedule time zone')}
          </label>
          <AppSelect
            id={zoneId}
            value={zone}
            onValueChange={(next) => onChange(expression, next)}
            options={zones}
          />
        </div>
      </div>
      {simple && at ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TriggerTimeFields
            hourId={timeId}
            value={`${pad2(at.hour)}:${pad2(at.minute)}`}
            onChange={(value) => {
              const [hour, minute] = value.split(':').map(Number)

              onChange(buildCron({ ...at, hour, minute }), zone)
            }}
          />
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-secondary">{t('Days')}</legend>
            {weekdays.map(({ value, short, full }) => (
              <Button
                key={value}
                type="button"
                size="xs"
                variant={at.days.includes(value) ? 'secondary' : 'ghost'}
                aria-label={full}
                aria-pressed={at.days.includes(value)}
                onClick={() => {
                  const days = weekly
                    ? [value]
                    : at.days.includes(value)
                      ? at.days.filter((day) => day !== value)
                      : [...at.days, value]

                  if (days.length) onChange(buildCron({ ...at, days }), zone)
                }}
              >
                {short}
              </Button>
            ))}
          </fieldset>
        </div>
      ) : (
        <label className="block space-y-1 text-secondary">
          <span>{t('Cron expression')}</span>
          <input
            id={timeId}
            dir="ltr"
            className={`${fieldClass} block h-9 font-mono`}
            value={expression}
            aria-invalid={invalid || undefined}
            onChange={(event) => onChange(event.target.value, zone)}
          />
        </label>
      )}
      {expiryFieldId && (
        <div className={conflict ? 'space-y-1 text-xs' : 'sr-only'}>
          <p role="status" className="text-warning">
            {conflict &&
              t('The automation expires at {expiry}. Its next run would be at {run}.', {
                expiry: dateTime(conflict.expiry),
                run: dateTime(conflict.first),
              })}
          </p>
          {conflict && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={(event) =>
                  event.currentTarget.ownerDocument.getElementById(timeId)?.focus()
                }
              >
                {t('Adjust schedule')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={(event) =>
                  event.currentTarget.ownerDocument.getElementById(expiryFieldId)?.focus()
                }
              >
                {t('Adjust expiry')}
              </Button>
            </div>
          )}
        </div>
      )}
      {preview.runs.length > 0 && (
        <div className="space-y-1 border-s-2 border-line-control ps-3 text-xs text-secondary">
          <p>
            {t('Next runs, your time')} · {zoneLabel(localZone, now)}
          </p>
          <ol className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            {preview.runs.map((run) => (
              <li key={run.toISOString()}>
                <time dateTime={run.toISOString()}>{dateTime(run)}</time>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}
