// Loops (MEP-994): the checks this person's Bots scheduled on themselves, what they cost this week,
// which look forgotten, and pause, resume or remove for each.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Pause, Play, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { GoalsPanel } from '../goals/GoalsPanel'

import { actOnLoop } from './client'
import { formatTokens, isOpen, orderLoops, topSpenders } from './contract'
import { loopKeys, loopsQuery } from './queries'

import type { LoopAction } from './client'
import type { LoopRow, LoopStatus } from './contract'

const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

const STATUS_LABEL: Record<LoopStatus, () => string> = {
  active: () => t('Active'),
  paused: () => t('Paused'),
  resolved: () => t('Settled'),
  exhausted: () => t('Gave up'),
  cancelled: () => t('Removed'),
}

type Props = {
  teamId: string
  userId: string
  sessions?: { sessionId: string; title: string }[]
  botName: (sessionId: string) => string | undefined
  onOpenConversation: (sessionId: string) => void
}

export function LoopsPanel({ teamId, userId, sessions, botName, onOpenConversation }: Props) {
  const client = useQueryClient()
  const query = useQuery(loopsQuery(teamId, userId))
  const [removing, setRemoving] = useState<LoopRow | null>(null)
  const act = useMutation({
    mutationFn: ({ kind, loopId }: { kind: LoopAction; loopId: string }) =>
      actOnLoop(teamId, kind, loopId),
    onError: (error) => toast.apiError(t('Could not change the loop'), error),
    onSettled: () => client.invalidateQueries({ queryKey: loopKeys.list(teamId, userId) }),
  })
  const name = (sessionId: string) => botName(sessionId) ?? t('Bot')

  if (query.isPending)
    return (
      <p role="status" aria-busy className="px-5 py-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  if (query.isError)
    return (
      <div className="px-5 py-6">
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )
  const rows = orderLoops(query.data.loops)
  const open = rows.filter(isOpen)
  const forgotten = open.filter((row) => row.forgotten).length
  const spenders = topSpenders(query.data.loops)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto border-t border-line-control px-3 py-4 sm:px-5">
      <p className="max-w-2xl text-sm text-secondary">
        {t(
          'When a Bot waits on something outside the chat (a merge, an approval, a reply), it schedules a check on itself here. With no answer yet, it checks again later, waiting longer each time, until it settles or reaches its limit.',
        )}
      </p>

      {sessions && (
        <GoalsPanel
          teamId={teamId}
          userId={userId}
          sessions={sessions}
          onOpen={onOpenConversation}
        />
      )}

      <section aria-label={t('Summary')} className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('Open loops')} value={String(open.length)} />
        <Stat
          label={t('Spent this week')}
          value={`${formatTokens(query.data.tokensWeek, locale)} ${t('tokens')}`}
        />
        <Stat label={t('Possibly forgotten')} value={String(forgotten)} warn={forgotten > 0} />
      </section>

      {spenders.length > 0 && (
        <section aria-labelledby="loops-top-spenders">
          <h2 id="loops-top-spenders" className="mb-1.5 text-xs font-semibold text-secondary">
            {t('Spending the most this week')}
          </h2>
          <ol className="flex flex-wrap gap-2">
            {spenders.map((entry) => (
              <li
                key={entry.sessionId}
                className="rounded-[10px] border border-line-control px-2.5 py-1 text-xs text-primary"
              >
                {name(entry.sessionId)} · {formatTokens(entry.tokensWeek, locale)} {t('tokens')}
              </li>
            ))}
          </ol>
        </section>
      )}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-secondary">
          {t('No loops yet. A Bot creates one when it has to come back to something later.')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={t('Loops')}>
          {rows.map((row) => (
            <LoopItem
              key={row.id}
              row={row}
              bot={name(row.sessionId)}
              busy={act.isPending && act.variables.loopId === row.id}
              onOpen={() => onOpenConversation(row.sessionId)}
              onAct={(kind) => act.mutate({ kind, loopId: row.id })}
              onRemove={() => setRemoving(row)}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title={t('Remove this loop?')}
        description={t('The Bot stops checking it. This cannot be undone.')}
        confirmLabel={t('Remove')}
        destructive
        onConfirm={() => {
          if (removing) act.mutate({ kind: 'removeLoop', loopId: removing.id })
          setRemoving(null)
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  )
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-line-control px-3 py-2.5">
      <p className="text-xs text-secondary">{label}</p>
      <p className={`text-lg font-semibold ${warn ? 'text-warning' : 'text-primary'}`}>{value}</p>
    </div>
  )
}

function LoopItem({
  row,
  bot,
  busy,
  onOpen,
  onAct,
  onRemove,
}: {
  row: LoopRow
  bot: string
  busy: boolean
  onOpen: () => void
  onAct: (kind: LoopAction) => void
  onRemove: () => void
}) {
  const open = isOpen(row)

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line-control px-3 py-2.5 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="truncate text-sm font-medium text-primary hover:underline"
            onClick={onOpen}
          >
            {row.reason}
          </button>
          <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-secondary">
            {STATUS_LABEL[row.status]()}
          </span>
          {row.forgotten && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] text-warning">
              <AlertTriangle aria-hidden className="size-3" />
              {t('Possibly forgotten')}
            </span>
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-secondary">{row.check}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tertiary">
          <span>{bot}</span>
          <span>
            {t('Checks')}: {row.checks}/{row.maxChecks}
          </span>
          {row.nextCheckAt && (
            <span className="inline-flex items-center gap-1">
              <RefreshCw aria-hidden className="size-3" />
              {t('Next check')}: {when.format(new Date(row.nextCheckAt))}
            </span>
          )}
          {open && (
            <span>
              {t('Until')}: {when.format(new Date(row.deadlineAt))}
            </span>
          )}
          <span>
            {t('This week')}: {formatTokens(row.tokensWeek, locale)} {t('tokens')}
          </span>
        </p>
      </div>
      {open && (
        <div className="flex shrink-0 gap-1.5">
          {row.status === 'active' ? (
            <Button variant="ghost" size="xs" disabled={busy} onClick={() => onAct('pauseLoop')}>
              <Pause aria-hidden className="size-3.5" />
              {t('Pause')}
            </Button>
          ) : (
            <Button variant="ghost" size="xs" disabled={busy} onClick={() => onAct('resumeLoop')}>
              <Play aria-hidden className="size-3.5" />
              {t('Resume')}
            </Button>
          )}
          <Button variant="ghost" size="xs" disabled={busy} onClick={onRemove}>
            <Trash2 aria-hidden className="size-3.5" />
            {t('Remove')}
          </Button>
        </div>
      )}
    </li>
  )
}
