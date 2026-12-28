import { useEffect, useMemo, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'

import type { BotProfile, BrowserProfile } from '../../../shared/mexerica/browser-profiles'

type Resolved = { current: BrowserProfile; partition: string }

/** The main process has already assigned a Bot's tab before it asks the dock to open it. */
export function useProfile(team: string, user?: string) {
  const { browserProfile: key, tabId } = useWorkspaceTab()
  const [result, setResult] = useState<{ scope: string; profile?: Resolved }>()
  const [attempt, retry] = useState(0)
  const scope = JSON.stringify([team, user, tabId, key?.id, attempt])
  const bot = key?.kind === 'bot'
  const assigned = useMemo(() => {
    if (key?.kind !== 'bot') return
    const current = key as BotProfile

    return current.partition ? { current, partition: current.partition } : undefined
  }, [key])
  const id = key?.id

  useEffect(() => {
    if (bot || !user) return
    let active = true

    void window.api
      .browserProfile({ action: 'resolve', team, user, id })
      .then((profile) => {
        if (active) setResult({ scope, profile })
      })
      .catch((error: unknown) => {
        if (!active) return
        setResult({ scope })
        toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
      })

    return () => {
      active = false
    }
  }, [id, bot, scope, team, user])
  const resolved = result?.scope === scope ? result : undefined

  return {
    profile: bot ? assigned : resolved?.profile,
    failure: bot ? !assigned : !!resolved && !resolved.profile,
    retry: () => retry((n) => n + 1),
  }
}
