import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { BergaError, request } from './client'
import { isRaw, list } from './parse-raw'
import { bergaKeys } from './queries'

import type { BergaRequest, BergaStep } from './contract'

type Target = { index: number; sessionId: string }
export type OpenAdjustmentDraft = (sessionId: string, teamId: string, text: string) => void

function stepTargets(teamId: string, userId: string, id: string, enabled: boolean) {
  return queryOptions({
    queryKey: bergaKeys.adjustments(teamId, userId, id),
    queryFn: async () => {
      const value = await request(teamId, { kind: 'readAdjustments', id })

      if (!isRaw(value) || !Array.isArray(value.steps)) throw new Error('Invalid step availability')

      return list(value.steps)
    },
    enabled,
    staleTime: 0,
    refetchInterval: 30_000,
  })
}

export function useStepAdjustment(
  teamId: string,
  userId: string,
  entry: BergaRequest,
  openDraft?: OpenAdjustmentDraft,
) {
  const enabled = Boolean(openDraft && entry.canInspectAdjustments)
  const target = useQuery(stepTargets(teamId, userId, entry.id, enabled), queryClient)
  const active = useRef(false)
  const inFlight = useRef<Target | null>(null)

  useLayoutEffect(() => {
    active.current = enabled

    return () => {
      active.current = false
      inFlight.current = null
    }
  }, [teamId, userId, entry.id, enabled])

  const mutation = useMutation(
    {
      mutationFn: async (expected: Target) => {
        const value = await request(teamId, {
          kind: 'confirmAdjustment',
          id: entry.id,
          ...expected,
        })

        if (
          !isRaw(value) ||
          value.index !== expected.index ||
          value.sessionId !== expected.sessionId
        )
          throw new Error('Wrong conversation')
      },
      onSuccess: (_result, expected) => {
        if (active.current && inFlight.current === expected) {
          openDraft?.(expected.sessionId, teamId, t('Please adjust this work.'))
        }
      },
      onError: (error, expected) => {
        if (active.current && inFlight.current === expected) {
          if (error instanceof BergaError && (error.status === 404 || error.status === 409)) {
            toast.error(t('This step is no longer available for an adjustment.'))
            void target.refetch()
          } else {
            toast.apiError(t('Could not open an adjustment draft'), error, {
              fallback: t('Check your connection and try again.'),
            })
          }
        }
      },
      onSettled: (_result, _error, expected) => {
        if (inFlight.current === expected) inFlight.current = null
      },
      retry: false,
    },
    queryClient,
  )

  function canOpen(step: BergaStep) {
    return (
      enabled &&
      !target.isError &&
      step.index !== undefined &&
      Boolean(step.sessionId) &&
      step.status === 'done' &&
      !step.held &&
      Boolean(
        target.data?.some(
          ({ index, sessionId }) => index === step.index && sessionId === step.sessionId,
        ),
      )
    )
  }

  return {
    canOpen,
    pending: mutation.isPending,
    failed: enabled && target.isError,
    retry: () => void target.refetch(),
    open(step: BergaStep) {
      if (
        !active.current ||
        inFlight.current ||
        !canOpen(step) ||
        step.index === undefined ||
        !step.sessionId
      )
        return
      const expected = { index: step.index, sessionId: step.sessionId }

      inFlight.current = expected
      mutation.mutate(expected)
    },
  }
}
