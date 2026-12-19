import { useMemo } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'

import { computerLink, hasAi, nextStep } from './readiness'

/** Where this team's new account stands: the AI, this computer, then the Bot. */
export function useFirstUse(teamId: string | undefined) {
  const state = useLocalRuntimeState()
  const { instances, loading } = useRuntimeInstances(teamId)
  const ai = useMemo(
    () =>
      hasAi({
        state,
        instances,
        cardRuntimeIds: new Set(),
        mexericaAi: false,
      }),
    [state, instances],
  )
  const computer = computerLink(state)

  return { loading, ai, computer, next: nextStep(ai, computer) }
}
