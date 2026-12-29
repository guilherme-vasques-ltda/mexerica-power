import { useMutation, useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { deadlineLabel } from '../projects-area/deliverables/deadlineLabel'
import {
  deadlineAlertsQuery,
  decisionCheckQuery,
} from '../projects-area/deliverables/decisionQueries'
import { openDeliverablesPage } from '../projects-area/deliverables/navigation'
import { useCapability } from '../projects/queries'

import type {
  DeadlineAlert,
  DecisionEvidence,
} from '../projects-area/deliverables/decisionContract'

type Scope = { teamId: string; userId: string }

function AlertCard({ item, teamId, userId }: Scope & { item: DeadlineAlert }) {
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])
  const check = decisionCheckQuery(teamId, userId, item.projectId, item.noteId)
  const action = useMutation(
    {
      mutationFn: async ({ evidence, copy }: { evidence: DecisionEvidence; copy: boolean }) => {
        const fresh = await queryClient.fetchQuery(check)

        if (!mounted.current) return
        const match =
          fresh.canManage &&
          fresh.checkId === item.checkId &&
          fresh.status === 'divergent' &&
          fresh.items.some(
            (row) =>
              row?.id === evidence.id &&
              row.revision === evidence.revision &&
              row.status === 'divergent',
          )

        if (!match || fresh.status !== 'divergent' || fresh.expected !== item.expected) {
          toast.error(t('Could not check'))

          return
        }
        if (copy) {
          await navigator.clipboard.writeText(
            [
              JSON.stringify(evidence.title),
              t('Please update the deadline in this deliverable to {deadline}.', {
                deadline: fresh.expected,
              }),
            ].join('\n'),
          )
          toast.success(t('Copied'))
        } else openDeliverablesPage(teamId, item.projectId, evidence.id)
      },
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: deadlineAlertsQuery(teamId, userId).queryKey }),
      onError: (error: unknown) =>
        toast.apiError(t('Could not check'), error, { fallback: t('Try again.') }),
    },
    queryClient,
  )

  return (
    <li className="space-y-2 rounded-md bg-surface-sunken p-3">
      <p className="flex items-start gap-2 text-sm font-medium text-primary">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
        <span>
          {t('Different deadline')} · <bdi>{item.projectName}</bdi>
        </span>
      </p>
      <p className="text-xs text-secondary">
        {t('Deadline')} · <bdi>{deadlineLabel(item.expected, item.expectedTimeZone)}</bdi>
      </p>
      <ul className="space-y-2">
        {item.items.map((row, i) => (
          <li key={row?.id ?? i} className="space-y-1">
            {row ? (
              <>
                <p className="break-words text-xs text-secondary" dir="auto">
                  <bdi>{row.title}</bdi> ·{' '}
                  {t('Version {version}', { version: String(row.revision) })} ·{' '}
                  {row.status === 'divergent'
                    ? t('Different deadline')
                    : row.status === 'verified'
                      ? t('Verified')
                      : t('Not verified')}
                  {row.value && (
                    <>
                      {' '}
                      · <bdi>{deadlineLabel(row.value, item.expectedTimeZone)}</bdi>
                    </>
                  )}
                  {row.line && <> · {t('Line {line}', { line: String(row.line) })}</>}
                </p>
                {row.status === 'divergent' && (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={action.isPending}
                      onClick={() => action.mutate({ evidence: row, copy: false })}
                    >
                      {t('Open')}
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={action.isPending}
                      onClick={() => action.mutate({ evidence: row, copy: true })}
                    >
                      {t('Copy request')}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-secondary">{t('Not verified')}</p>
            )}
          </li>
        ))}
      </ul>
    </li>
  )
}

export function DeadlineAlerts({ teamId, userId }: Scope) {
  const enabled = useCapability(teamId, 'decisionDeliveryChecks')
  const query = useQuery({ ...deadlineAlertsQuery(teamId, userId), enabled }, queryClient)

  if (!enabled || (query.isSuccess && !query.data.length)) return null

  return (
    <section aria-label={t('Check deliverables')} className="space-y-2">
      <h2 className="text-sm font-semibold text-primary">{t('Check deliverables')}</h2>
      {query.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-xs text-secondary">
            {t('Could not check')}
          </p>
          <Button size="xs" variant="ghost" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status" className="text-xs text-secondary">
          {t('Checking…')}
        </p>
      ) : (
        <ul className="space-y-2">
          {query.data.map((item) => (
            <AlertCard
              key={JSON.stringify([teamId, userId, item.noteId, item.checkId])}
              item={item}
              teamId={teamId}
              userId={userId}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
