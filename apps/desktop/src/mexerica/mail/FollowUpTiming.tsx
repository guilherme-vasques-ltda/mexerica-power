import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronDown } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { openDecisionSource } from '../projects/decision-navigation'
import { locale, t } from '../../i18n'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { ReactNode } from 'react'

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

export function FollowUpTiming({
  item,
  now,
  deadlineId,
  teamId,
  children,
}: {
  item: FollowUpCard
  now: Date
  deadlineId: string
  teamId: string
  children: ReactNode
}) {
  const { checkedAt, dueAt, nextAt, state, timeZone } = item
  const deadline = new Date(dueAt)
  const linked = item.linkedDecision
  const review = state !== 'paused' && item.decisionNeedsReview && linked
  const clockFormat = clock(timeZone)
  const exact = new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const details = [
    { label: t('Deadline'), date: dueAt },
    ...(state === 'scheduled' ? [{ label: t('Next check'), date: nextAt }] : []),
    ...(checkedAt ? [{ label: t('Checked'), date: checkedAt }] : []),
  ]

  return (
    <Collapsible.Root
      render={<li />}
      data-hour12={clockFormat.resolvedOptions().hour12}
      className="grid grid-cols-[4.25rem_minmax(0,1fr)_auto] items-start gap-x-3 px-0.5 py-3 [overflow-wrap:anywhere] data-[hour12=true]:grid-cols-[5rem_minmax(0,1fr)_auto]"
    >
      <Collapsible.Trigger
        render={
          <Button
            variant="ghost"
            className="group -ms-1 h-auto min-w-0 justify-start gap-1 rounded-md px-1 pt-0.5 pb-1 text-start whitespace-normal enabled:hover:text-link data-[panel-open]:text-link"
          />
        }
      >
        <span className="sr-only">{t('Deadline')}</span>
        <time id={deadlineId} dateTime={dueAt} className="min-w-0">
          {review && <span className="block text-link">{t('Check deadline')}</span>}
          <bdi className="block text-[16px] leading-tight font-semibold whitespace-nowrap tabular-nums">
            {clockFormat.format(deadline)}
          </bdi>
          <span className="mt-0.5 flex items-start gap-0.5 text-[11px] leading-snug text-tertiary group-focus-visible:text-link group-data-[panel-open]:text-link">
            <bdi className="first-letter:uppercase">{shortDay(deadline, timeZone, now)}</bdi>
            <ChevronDown
              aria-hidden
              className="size-3 shrink-0 transition-transform duration-150 group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
            />
          </span>
        </time>
      </Collapsible.Trigger>
      {children}
      <Collapsible.Panel className="t-acc-collapsible col-span-full">
        <dl className="grid grid-cols-[fit-content(44%)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 px-1 pt-2 text-xs text-secondary">
          {details.map(({ label, date }) => (
            <div className="contents" key={date + label}>
              <dt className="text-tertiary">{label}</dt>
              <dd className="font-medium text-primary tabular-nums">
                <time dateTime={date}>
                  <bdi>{exact.format(new Date(date))}</bdi>
                </time>
              </dd>
            </div>
          ))}
          <dt className="text-tertiary">{t('Time zone')}</dt>
          <dd className="font-medium text-primary">
            <bdi>{timeZone.replaceAll('_', ' ')}</bdi>
          </dd>
        </dl>
        {review && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openDecisionSource(teamId, review.projectId, review.decisionId)}
          >
            {t('Open in Wiki')}
          </Button>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
