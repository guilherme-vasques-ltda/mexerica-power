import { useMemo } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { hasComputer } from '../computer/here'
import { useLegacyAiLinks } from '../connect-ai/state'

import { computerLink, hasAi, nextStep } from './readiness'

/** Where this team's new account stands: the AI, this computer, then the Bot. */
export function useFirstUse(teamId: string | undefined) {
  const state = useLocalRuntimeState()
  const { instances, loading: instancesLoading } = useRuntimeInstances(teamId)
  const { data: rawLinks, isLoading: linksLoading } = useLegacyAiLinks()
  const localInstances = state?.instances
  const cardRuntimeIds = useMemo(() => {
    if (!rawLinks?.length || !localInstances?.length) return new Set<string>()
    const present = new Set(localInstances.map((item) => item.instanceId))

    return new Set(
      rawLinks.filter((link) => present.has(link.instanceId)).map((link) => link.runtimeId),
    )
  }, [rawLinks, localInstances])
  const ai = useMemo(
    () =>
      hasAi({
        state,
        instances,
        cardRuntimeIds,
      }),
    [state, instances, cardRuntimeIds],
  )
  const computer = hasComputer() ? computerLink(state) : 'ready'

  return {
    loading: instancesLoading || linksLoading,
    ai,
    computer,
    next: nextStep(ai, computer),
  }
}
