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
  Undo2,
} from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { changeText } from '../../act-alone/labels'
import { useActionUndo } from '../../act-alone/queries'
import { UndoAction } from '../../act-alone/UndoAction'
import { clockLabel } from '../../clock-format/preference'
import { BERGA_NAME } from '../name'

import { actionLabel, approvalLabel, outcomeLabel, replyReason } from './history-labels'
import { HISTORY_BERGA } from './history-types'

import type { AloneKind } from '../../act-alone/types'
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
  undone: [Undo2, 'text-secondary'],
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

function RowUndo({ teamId, kind, id }: { teamId: string; kind: AloneKind; id: string }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1.5">
      <UndoAction teamId={teamId} kind={kind} undo={useActionUndo({ teamId, id, kind }, true)} />
    </div>
  )
}

function Row({
  teamId,
  entry,
  onOpenSession,
}: {
  teamId: string
  entry: HistoryEntry
  onOpenSession: (sessionId: string) => void
}) {
  const [Icon, tone] = LOOK[entry.outcome]
  const { sessionId, subject, undoId } = entry
  const action = actionLabel(entry)
  const berga = entry.kind === 'reply' || entry.botId === HISTORY_BERGA
  // A change made in a conversation with no Bot was a task's.
  const other = entry.kind === 'change' && !entry.botId ? t('Task') : t('Bot')
  const who = berga ? BERGA_NAME : (entry.botName ?? other)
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
        {entry.changes?.map((change) => (
          <p key={change.field} className="mt-0.5 break-words text-secondary">
            {changeText(change)}
          </p>
        ))}
        {subject && undoId && <RowUndo teamId={teamId} kind={subject} id={undoId} />}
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
  teamId,
  entries,
  onOpenSession,
}: {
  teamId: string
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
              <Row key={entry.id} teamId={teamId} entry={entry} onOpenSession={onOpenSession} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
