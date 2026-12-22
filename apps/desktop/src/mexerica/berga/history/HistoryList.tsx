// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import {
  Ban,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CircleX,
  Clock3,
  Contrast,
  Forward,
  TriangleAlert,
} from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { clockLabel } from '../../clock-format/preference'
import { BERGA_NAME } from '../name'

import { actionLabel, approvalLabel, outcomeLabel, replyReason } from './history-labels'

import type { HistoryEntry, HistoryOutcome } from './history-types'
import type { LucideIcon } from 'lucide-react'

const LOOK: Record<HistoryOutcome, [LucideIcon, string]> = {
  done: [CircleCheck, 'text-status-success'],
  review: [Clock3, 'text-status-warning'],
  unconfirmed: [CircleHelp, 'text-status-warning'],
  running: [CircleDot, 'text-secondary'],
  waiting: [Clock3, 'text-secondary'],
  incomplete: [Contrast, 'text-status-warning'],
  handoff_needed: [Forward, 'text-status-attention'],
  blocked: [TriangleAlert, 'text-status-danger'],
  failed: [CircleX, 'text-status-danger'],
  refused: [Ban, 'text-secondary'],
  declined: [Ban, 'text-secondary'],
  stopped: [Ban, 'text-secondary'],
  skipped: [Ban, 'text-secondary'],
}

function dayLabel(date: Date): string {
  if (date.toDateString() === new Date().toDateString()) return t('Today')

  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date)
}

function byDay(entries: HistoryEntry[]) {
  const days = new Map<string, { date: Date; entries: HistoryEntry[] }>()

  for (const entry of entries) {
    const date = new Date(entry.at)
    const day = days.get(date.toDateString())

    if (day) day.entries.push(entry)
    else days.set(date.toDateString(), { date, entries: [entry] })
  }

  return [...days]
}

function Row({
  entry,
  onOpenSession,
}: {
  entry: HistoryEntry
  onOpenSession: (sessionId: string) => void
}) {
  const [Icon, tone] = LOOK[entry.outcome]
  const { sessionId } = entry
  const action = actionLabel(entry)
  const who = entry.kind === 'reply' ? BERGA_NAME : (entry.botName ?? t('Bot'))
  const facts = [who, entry.title && action, entry.project, approvalLabel(entry.approval)]

  return (
    <li className="flex items-start gap-2.5 border-t border-line-control/50 py-2.5 first:border-t-0">
      <Icon aria-hidden strokeWidth={2} className={clsx('mt-0.5 size-3.5 shrink-0', tone)} />
      <div className="min-w-0 flex-1 text-[12.5px]">
        <p className="break-words font-medium text-primary">{entry.title || action}</p>
        <p className="mt-0.5 break-words text-secondary">
          <span className={clsx('font-medium', tone)}>{outcomeLabel(entry.outcome)}</span>
          {[...facts, replyReason(entry)].filter(Boolean).map((fact) => ` · ${String(fact)}`)}
        </p>
      </div>
      {sessionId && (
        <Button
          size="xs"
          variant="ghost"
          className="-mt-0.5 shrink-0"
          onClick={() => onOpenSession(sessionId)}
        >
          {t('Open conversation')}
        </Button>
      )}
      <time
        dateTime={entry.at}
        className="mt-0.5 min-w-12 shrink-0 text-right text-[11px] tabular-nums text-tertiary"
      >
        {clockLabel(entry.at)}
      </time>
    </li>
  )
}

/** What was done, newest first and under the day it happened. */
export function HistoryList({
  entries,
  onOpenSession,
}: {
  entries: HistoryEntry[]
  onOpenSession: (sessionId: string) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      {byDay(entries).map(([key, day]) => (
        <section key={key} aria-label={dayLabel(day.date)}>
          <h3 className="text-[12.5px] font-semibold text-primary first-letter:uppercase">
            {dayLabel(day.date)}
          </h3>
          <ul>
            {day.entries.map((entry) => (
              <Row key={entry.id} entry={entry} onOpenSession={onOpenSession} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
