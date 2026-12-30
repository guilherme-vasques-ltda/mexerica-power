// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { useFirstUse } from '../../mexerica/first-use/useFirstUse'

import { resolveOwnTeam } from './tour/claimComputer'

import type { AtlasTeam } from '../../types'

export function useOnboardingTeam(onCreateWorkspace: (name: string) => Promise<AtlasTeam>) {
  const [teamId, setTeamId] = useState<string | undefined>(undefined)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const resolving = useRef<Promise<string> | null>(null)
  const createWorkspace = useStableCallback(onCreateWorkspace)

  useEffect(() => {
    let active = true

    // A replay of the effect must share the pending first workspace creation.
    resolving.current ??= resolveOwnTeam((name) =>
      createWorkspace(name === 'My workspace' ? t('My workspace') : name),
    )
    void resolving.current.then(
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
    resolving.current = null
    setError(false)
    setAttempt((n) => n + 1)
  }

  return { teamId, error, retry }
}

export function useWakeReadiness(teamId: string | undefined, connectedHere: boolean) {
  const { ai, computer, loading } = useFirstUse(teamId)

  return { ai: connectedHere || ai, computer, loading: !teamId || loading }
}
