import { useMutation } from '@tanstack/react-query'
import { Square } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { StopConfirm } from '../work-tree/StopBranch'
import { tasksStopText } from '../work-tree/tasksStopText'

import { stopRequest, stopStep } from './client'
import { stepsAfter } from './steps-after'

import type { BergaRequest, BergaStep } from './contract'
import type { ReactNode } from 'react'

export type RequestStops = {
  /** The button of one step; undefined when no step of the request can be stopped by itself. */
  button: (step: BergaStep) => ReactNode
  /** The question under that step, while it is open. */
  below: (step: BergaStep) => ReactNode
  /** Opens the question about the whole request; absent when there is nothing to stop. */
  onStopAll?: () => void
  /** The question about the whole request, while it is open. */
  all: ReactNode
}

function stepStopText(request: BergaRequest, step: BergaStep) {
  const after = stepsAfter(request.steps, step)

  if (after === 0) return t('The other steps continue.')

  return after === 1
    ? t('1 step that depends on it will not start. The others continue.')
    : t('{count} steps that depend on it will not start. The others continue.', { count: after })
}

/** Stops one step or the whole request from where its steps are listed, after asking. */
export function useRequestStops(
  request: BergaRequest | undefined,
  teamId: string,
  refresh: () => Promise<unknown>,
): RequestStops {
  const [asking, setAsking] = useState<number | 'all'>()
  const stop = useMutation(
    {
      mutationFn: (target: number | 'all') =>
        target === 'all'
          ? stopRequest(teamId, request?.id ?? '')
          : stopStep(teamId, request?.id ?? '', target),
      onSuccess: () => toast.success(t('Stop requested')),
      onError: (error, target) =>
        toast.apiError(
          target === 'all' ? t('Could not stop the request') : t('Could not stop this step'),
          error,
        ),
      onSettled: refresh,
      retry: false,
    },
    queryClient,
  )
  const close = () => setAsking(undefined)
  const confirm = (target: number | 'all') => {
    close()
    if (!stop.isPending) stop.mutate(target)
  }
  const stoppable = request?.canStop ? request.steps.filter((step) => step.canStop) : []
  const several = (request?.steps.length ?? 0) > 1

  return {
    button: (step) => {
      if (!several || stoppable.length === 0) return undefined
      const { index } = step

      return step.canStop && index !== undefined ? (
        <IconButton
          size="sm"
          icon={<Square aria-hidden />}
          label={t('Stop “{title}”', { title: step.title || t('Untitled') })}
          disabled={stop.isPending}
          onClick={() => setAsking(index)}
        />
      ) : null
    },
    below: (step) =>
      request && step.canStop && step.index !== undefined && asking === step.index ? (
        <StopConfirm
          title={t('Stop this step?')}
          text={stepStopText(request, step)}
          action={t('Stop')}
          onStop={() => confirm(asking)}
          onCancel={close}
        />
      ) : null,
    onStopAll: request?.canStop && !stop.isPending ? () => setAsking('all') : undefined,
    all:
      request?.canStop && asking === 'all' ? (
        <StopConfirm
          title={t('Stop this request?')}
          text={
            // An older server does not say which steps can still be stopped.
            stoppable.length > 0
              ? tasksStopText(stoppable.length)
              : t(
                  'No new step starts, and the running ones are asked to stop. What already happened stays as it is.',
                )
          }
          action={t('Stop all|tasks')}
          onStop={() => confirm('all')}
          onCancel={close}
        />
      ) : null,
  }
}
