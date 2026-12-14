import { useMutation } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { changeRequestPause, stopRequest } from './client'
import { pauseLabel } from './labels'

import type { BergaRequest } from './contract'

export function PauseStatus({ request }: { request: BergaRequest }) {
  const p = request.pause

  if (!p || (p.state === 'running' && p.pendingCount && !p.uncertainCount)) return null
  const counts = [
    [t('Starting'), p.startingCount],
    [t('Running'), p.runningCount],
    [t('Waiting'), p.waitingCount],
    [t('Status to confirm'), p.uncertainCount],
  ] as const
  const activity = counts.filter(([, n]) => n).map(([label, n]) => `${label}: ${String(n)}`)

  return (
    <div
      role="status"
      className="rounded-lg bg-surface-sunken px-3 py-2 text-[12.5px] leading-relaxed text-secondary"
    >
      {request.status === 'attention' && <p>{pauseLabel(request)}</p>}
      {p.state === 'running' && !p.pendingCount && t('All steps have already been dispatched.')}
      {p.state === 'pausing' && (
        <>
          <p className="font-medium text-primary">{activity.join(' · ')}</p>
          {t('Next steps are on hold. Steps already dispatched may continue.')}
        </>
      )}
      {p.state === 'paused' &&
        (p.pendingCount ? t('Progress saved.') : t('Resume to receive the result.'))}
      {p.uncertainCount > 0 && <p>{t('Unconfirmed starts are not repeated and may time out.')}</p>}
    </div>
  )
}

export function RequestActions({
  request,
  teamId,
  refresh,
}: {
  request: BergaRequest
  teamId: string
  refresh: () => Promise<unknown>
}) {
  const [confirm, setConfirm] = useState<'resume' | 'stop' | null>(null)
  const p = request.pause
  const change = useMutation(
    {
      mutationFn: async (kind: 'pause' | 'resume' | 'stop') => {
        if (kind === 'stop') {
          await stopRequest(teamId, request.id)
          toast.success(t('Stop requested'))
        } else if (p) {
          const state = await changeRequestPause(teamId, request.id, kind, p.revision)

          if (state === 'no_slot')
            toast.error(t('No slot available. Still paused. Try again later.'))
          if (state === 'nothing_to_pause') toast.info(t('All steps have already been dispatched.'))
        }
      },
      onError: (error, kind) =>
        toast.apiError(
          kind === 'stop' ? t('Could not stop the request') : t('Could not update request'),
          error,
        ),
      onSettled: async () => {
        await refresh()
      },
      retry: false,
    },
    queryClient,
  )
  const resume = confirm === 'resume'
  const cancelLabel = p ? t('Cancel request') : t('Stop request')
  const stopTitle = p ? cancelLabel : t('Stop this request?')

  return (
    <>
      {p?.state === 'running' && p.pendingCount > 0 && (
        <Button
          size="sm"
          variant="secondary"
          disabled={change.isPending}
          onClick={() => change.mutate('pause')}
        >
          <Pause aria-hidden className="size-3.5" />
          {t('Pause next steps')}
        </Button>
      )}
      {p && p.state !== 'running' && (
        <Button size="sm" disabled={change.isPending} onClick={() => setConfirm('resume')}>
          <Play aria-hidden className="size-3.5" />
          {t('Resume request')}
        </Button>
      )}
      {request.canStop && (
        <Button
          size="sm"
          variant="secondary"
          disabled={change.isPending}
          onClick={() => setConfirm('stop')}
        >
          {cancelLabel}
        </Button>
      )}
      <AppAlertDialog
        open={confirm !== null}
        destructive={!resume}
        title={resume ? t('Resume request') : stopTitle}
        description={
          resume ? (
            t('“{title}” · Pending: {count}. Resuming does not approve any actions.', {
              title: request.title,
              count: p?.pendingCount ?? 0,
            })
          ) : (
            <>
              {t(
                'No new step starts, and the running ones are asked to stop. What already happened stays as it is.',
              )}{' '}
              {p && t('Cancellation is final.')}
            </>
          )
        }
        confirmLabel={resume ? t('Confirm') : cancelLabel}
        cancelLabel={p ? t('Back') : undefined}
        onConfirm={() => {
          if (confirm && !change.isPending) change.mutate(confirm)
        }}
        onClose={() => setConfirm(null)}
      />
    </>
  )
}
