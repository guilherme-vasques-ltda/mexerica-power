import { useMemo } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useConnectAiLinks } from '../connect-ai/state'

import { computerLink, hasAi, nextStep } from './readiness'

/** Where this team's new account stands: the AI, this computer, then the Bot. */
export function useFirstUse(teamId: string | undefined) {
  const state = useLocalRuntimeState()
  const { instances, loading } = useRuntimeInstances(teamId)
  const links = useConnectAiLinks()
  const cardRuntimeIds = useMemo(() => new Set(links.map((link) => link.runtimeId)), [links])
  const ai = useMemo(
    () =>
      hasAi({
        state,
        instances,
        cardRuntimeIds,
        mexericaAi: false,
      }),
    [state, instances, cardRuntimeIds],
  )
  const computer = computerLink(state)

  return { loading, ai, computer, next: nextStep(ai, computer) }
}
