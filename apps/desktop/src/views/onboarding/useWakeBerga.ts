// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useMemo, useState } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { useLegacyAiLinks } from '../../mexerica/connect-ai/state'
import { computerLink, hasAi } from '../../mexerica/first-use/readiness'

import { resolveOwnTeam } from './tour/claimComputer'

import type { AtlasTeam } from '../../types'

export function useOnboardingTeam(onCreateWorkspace: (name: string) => Promise<AtlasTeam>) {
  const [teamId, setTeamId] = useState<string | undefined>(undefined)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const createWorkspace = useStableCallback(onCreateWorkspace)

  useEffect(() => {
    let active = true

    void resolveOwnTeam((name) =>
      createWorkspace(name === 'My workspace' ? t('My workspace') : name),
    ).then(
      (id) => {
        if (active) setTeamId(id)
      },
      (err: unknown) => {
        console.warn('[onboarding] team creation failed', err)
        if (active) setError(true)
      },
    )

    return () => {
      active = false
    }
  }, [attempt, createWorkspace])

  const retry = () => {
    setError(false)
    setAttempt((n) => n + 1)
  }

  return { teamId, error, retry }
}

export function useWakeReadiness(teamId: string | undefined, connectedHere: boolean) {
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
      connectedHere ||
      hasAi({
        state,
        instances,
        cardRuntimeIds,
        mexericaAi: false,
      }),
    [connectedHere, state, instances, cardRuntimeIds],
  )

  return {
    ai,
    computer: computerLink(state),
    loading: !teamId || instancesLoading || linksLoading,
  }
}
