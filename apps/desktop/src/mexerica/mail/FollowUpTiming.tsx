import { Collapsible } from '@base-ui/react/collapsible'
import { CalendarClock, ChevronDown } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

const clock = (timeZone: string) =>
  new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' })

function calendarDay(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date)
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value)

  return Date.UTC(number('year'), number('month') - 1, number('day'))
}

function shortDay(date: Date, timeZone: string, now: Date) {
  const daysAway = (calendarDay(date, timeZone) - calendarDay(now, timeZone)) / 86400000

  if (daysAway === 0 || daysAway === 1)
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(daysAway, 'day')

  return new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric' }).format(date)
}

export function FollowUpWhen({ at, item, now }: { at: string; item: FollowUpCard; now: Date }) {
  const date = new Date(at)
  const { timeZone, dueAt } = item
  const sameDay = calendarDay(date, timeZone) === calendarDay(new Date(dueAt), timeZone)
  const time = clock(timeZone).format(date)

  return (
    <time dateTime={at}>
      {!sameDay && (
        <>
          <bdi>{shortDay(date, timeZone, now)}</bdi>
          {' · '}
        </>
      )}
      <bdi>{time}</bdi>
    </time>
  )
}

export function FollowUpTiming({ item, now }: { item: FollowUpCard; now: Date }) {
  const { checkedAt, dueAt, nextAt, state, timeZone } = item
  const deadline = new Date(dueAt)
  const exact = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'full', timeStyle: 'long' })
  const details = [
    { label: t('Deadline'), date: dueAt },
    ...(state === 'scheduled' ? [{ label: t('Scheduled'), date: nextAt }] : []),
  ]

  return (
    <Collapsible.Root>
      <Collapsible.Trigger
        render={
          <Button
            variant="ghost"
            className="follow-up-deadline group h-auto w-full min-w-0 justify-start gap-2 rounded-lg px-2 py-1.5 text-start whitespace-normal enabled:hover:text-primary"
          />
        }
      >
        <CalendarClock
          aria-hidden
          className="size-4 shrink-0 text-[rgb(var(--follow-up-accent))]"
        />
        <span className="min-w-0 shrink-0 text-xs text-secondary">{t('Deadline')}</span>
        <time
          dateTime={dueAt}
          className="flex min-w-0 flex-1 flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5 text-[13px] leading-tight text-primary tabular-nums"
        >
          <bdi className="first-letter:uppercase">{shortDay(deadline, timeZone, now)}</bdi>
          <span aria-hidden className="text-secondary">
            ·
          </span>
          <bdi className="whitespace-nowrap text-[15px] font-bold">
            {clock(timeZone).format(deadline)}
          </bdi>
        </time>
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 text-secondary transition-transform duration-200 group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
        />
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="space-y-1 px-2 pt-2 text-xs text-secondary">
          <dl className="space-y-1">
            <div>
              <dt className="inline font-medium">{t('Time zone')}</dt>{' '}
              <dd className="inline">
                <bdi>{timeZone}</bdi>
              </dd>
            </div>
            {details.map(({ label, date }) => (
              <div key={date + label}>
                <dt className="inline font-medium">{label}</dt>{' '}
                <dd className="inline">
                  <time dateTime={date}>
                    <bdi>{exact.format(new Date(date))}</bdi>
                  </time>
                </dd>
              </div>
            ))}
          </dl>
          {checkedAt && (
            <p>
              {t('Checked {time}', { time: `\u2068${exact.format(new Date(checkedAt))}\u2069` })}
            </p>
          )}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
