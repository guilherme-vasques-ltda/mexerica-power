import { useMemo } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useMexericaAiOffered } from '../connect-ai/mexerica-ai-offer'
import { useConnectAiLinks } from '../connect-ai/state'

import { computerLink, hasAi, nextStep } from './readiness'

/** Where this team's new account stands: the AI, this computer, then the Bot. */
export function useFirstUse(teamId: string | undefined) {
  const state = useLocalRuntimeState()
  const { instances, loading } = useRuntimeInstances(teamId)
  const links = useConnectAiLinks()
  const mexericaAi = useMexericaAiOffered()
  const ai = useMemo(
    () =>
      hasAi({
        state,
        instances,
        cardRuntimeIds: new Set(links.map((link) => link.runtimeId)),
        mexericaAi,
      }),
    [state, instances, links, mexericaAi],
  )
  const computer = computerLink(state)

  return { loading, ai, computer, next: nextStep(ai, computer) }
}
