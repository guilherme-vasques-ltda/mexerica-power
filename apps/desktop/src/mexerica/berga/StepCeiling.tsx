// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { startStep } from './client'
import { RouteEditor } from './RouteEditor'

import type { BergaRequest, BergaStep } from './contract'

/** What the person can do about a step a ceiling holds: change the ceiling, or start it anyway. */
export function StepCeiling({
  step,
  request,
  teamId,
  userId,
  refresh,
}: {
  step: BergaStep
  request: BergaRequest
  teamId: string
  userId: string
  refresh: () => Promise<unknown>
}) {
  const [editing, setEditing] = useState(false)
  const { ceiling, index } = step
  const start = useMutation(
    {
      mutationFn: () => startStep(teamId, request.id, index ?? 0, ceiling?.receipt ?? ''),
      onError: (error) => toast.apiError(t('Could not start this step'), error),
      onSettled: refresh,
      retry: false,
    },
    queryClient,
  )

  if (!ceiling || index === undefined || !request.canStop) return null

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          {t('Change the limit')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={start.isPending || (request.pause && request.pause.state !== 'running')}
          onClick={() => start.mutate()}
        >
          {ceiling.started ? t('Continue anyway') : t('Start anyway')}
        </Button>
      </div>
      {editing && (
        <RouteEditor
          teamId={teamId}
          userId={userId}
          botId={step.botId}
          onSaved={() => void refresh()}
          limitsOnly
        />
      )}
    </div>
  )
}
