// One-time checks (MEP-1554): the person schedules a read of one web address, accepts or refuses what
// a Bot suggested, and cancels what has not run yet. The result itself is in the conversation.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'
import { clearFailureNotice, keepFailureNotice } from '../failureNotice'

import { canCancel, orderChecks } from './contract'
import { NewCheckDialog } from './NewCheckDialog'
import { actOnCheck, checkKeys, checksQuery } from './queries'

import type { CheckRow } from './contract'
import type { CheckAction } from './queries'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

function statusLabel({ status, outcome }: CheckRow): string {
  switch (status) {
    case 'proposed':
      return t('Waiting for you')
    case 'scheduled':
      return t('Scheduled')
    case 'running':
      return t('Running')
    case 'refused':
      return t('Not allowed')
    case 'uncertain':
      return t('Unknown result')
    case 'expired':
      return t('Expired')
    case 'cancelled':
      return t('Cancelled')
    case 'done':
      if (outcome === 'match') return t('As expected')

      return outcome === 'no_match' ? t('Not as expected') : t('No valid answer')
  }
}

type Props = {
  teamId: string
  userId: string
  conversations: { sessionId: string; title: string }[]
  onOpenConversation: (sessionId: string) => void
}

export function OneTimeChecksPanel({ teamId, userId, conversations, onOpenConversation }: Props) {
  const client = useQueryClient()
  const query = useQuery(checksQuery(teamId, userId))
  const [creating, setCreating] = useState(false)
  const [asking, setAsking] = useState<{ kind: CheckAction; row: CheckRow } | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: checkKeys.list(teamId, userId) })
  const act = useMutation({
    mutationFn: ({ kind, row }: { kind: CheckAction; row: CheckRow }) =>
      actOnCheck(teamId, kind, row.id),
    onSuccess: (_result, { row }) => clearFailureNotice(`check:${row.id}`),
    onError: (error, { row }) =>
      keepFailureNotice(
        `check:${row.id}`,
        toast.apiError(t('Could not change the check'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      ),
    onSettled: refresh,
  })
  const names = new Map(conversations.map((row) => [row.sessionId, row.title]))

  if (query.isPending)
    return (
      <p role="status" aria-busy className="px-5 py-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  // A failed refresh does not take the form, and what was typed, away.
  if (query.data === undefined || (query.isError && !creating))
    return (
      <div className="px-5 py-6">
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )
  const rows = orderChecks(query.data)
  const accepting = asking?.kind === 'approveCheck'

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto border-t border-line-control px-3 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-prose text-sm text-secondary">
          {t(
            'Look at a web address once, at the time you choose. The result appears in the conversation and uses no AI.',
          )}
        </p>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus aria-hidden className="size-3.5" />
          {t('New check')}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-secondary">{t('No one-time checks yet.')}</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={t('One-time checks')}>
          {rows.map((row) => (
            <CheckItem
              key={row.id}
              row={row}
              conversation={names.get(row.sessionId)}
              busy={act.isPending && act.variables.row.id === row.id}
              onOpen={() => onOpenConversation(row.sessionId)}
              onAsk={(kind) => setAsking({ kind, row })}
            />
          ))}
        </ul>
      )}

      {creating && (
        <NewCheckDialog
          teamId={teamId}
          conversations={conversations}
          onCreated={() => {
            setCreating(false)
            void refresh()
          }}
          onClose={() => setCreating(false)}
        />
      )}
      <ConfirmDialog
        open={Boolean(asking)}
        title={accepting ? t('Accept this check?') : t('Cancel this check?')}
        description={
          accepting ? (
            <>
              {t('The server will open this address once, at the set time:')}
              <span className="mt-2 block max-h-40 overflow-y-auto break-all text-primary">
                {asking.row.http?.url}
              </span>
            </>
          ) : (
            t('It will not run. This cannot be undone.')
          )
        }
        confirmLabel={accepting ? t('Accept') : t('Cancel check')}
        cancelLabel={t('Back')}
        destructive={!accepting}
        onConfirm={() => {
          if (asking) act.mutate(asking)
          setAsking(null)
        }}
        onClose={() => setAsking(null)}
      />
    </div>
  )
}

function CheckItem({
  row,
  conversation,
  busy,
  onOpen,
  onAsk,
}: {
  row: CheckRow
  conversation?: string
  busy: boolean
  onOpen: () => void
  onAsk: (kind: CheckAction) => void
}) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line-control px-3 py-2.5 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-words text-sm font-medium text-primary">{row.label}</span>
          <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-secondary">
            {statusLabel(row)}
          </span>
        </div>
        {row.http && (
          <p dir="ltr" className="mt-0.5 break-all text-start text-xs text-secondary">
            {row.http.url}
          </p>
        )}
        {row.http?.expectBodyContains && (
          <p className="mt-0.5 break-words text-xs text-secondary">
            {t('Text to find')}: {row.http.expectBodyContains}
          </p>
        )}
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tertiary">
          <time dateTime={row.dueAt}>{clockLabel(row.dueAt, dateTime)}</time>
          {row.createdBy === 'bot' && <span>{t('Suggested by the Bot')}</span>}
          {conversation && (
            <button type="button" className="truncate hover:underline" onClick={onOpen}>
              {conversation}
            </button>
          )}
        </p>
      </div>
      {canCancel(row) && (
        <div className="flex shrink-0 gap-1.5">
          {row.status === 'proposed' && (
            <Button
              variant="secondary"
              size="xs"
              disabled={busy}
              onClick={() => onAsk('approveCheck')}
            >
              {t('Accept')}
            </Button>
          )}
          <Button variant="ghost" size="xs" disabled={busy} onClick={() => onAsk('cancelCheck')}>
            {t('Cancel check')}
          </Button>
        </div>
      )}
    </li>
  )
}
