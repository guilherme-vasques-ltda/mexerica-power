import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'
import { PERSONAL_CREDENTIALS_CHANGED } from '../views/settings/personalCredentials'

import type { GmailChange } from './gmail-contract'

const gmailAccountKey = (teamId: string, botId?: string) =>
  [...queryKeys.team(teamId), 'gmail-accounts', ...(botId === undefined ? [] : [botId])] as const

export function refreshGmailAccounts(teamId: string) {
  return queryClient.invalidateQueries({ queryKey: gmailAccountKey(teamId) })
}

export function useGmailAccounts(teamId: string, enabled: boolean, botId?: string) {
  const result = useQuery(
    {
      queryKey: gmailAccountKey(teamId, botId),
      queryFn: () => api.atlasGmailAccounts(teamId, botId),
      enabled,
    },
    queryClient,
  )

  useEffect(() => {
    if (!enabled) return
    const reload = () => void refreshGmailAccounts(teamId)

    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, reload)

    return () => window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, reload)
  }, [enabled, teamId])

  return enabled ? result.data : undefined
}

export function useGmailChange(teamId: string) {
  return useMutation(
    {
      mutationFn: (change: GmailChange) => api.atlasWriteGmailAccount(teamId, change),
      onError: (err, change) =>
        toast.apiError(
          change.kind === 'rename'
            ? t('Could not rename Gmail account')
            : t('Failed to update credentials'),
          err,
        ),
      onSettled: () => refreshGmailAccounts(teamId),
    },
    queryClient,
  )
}
