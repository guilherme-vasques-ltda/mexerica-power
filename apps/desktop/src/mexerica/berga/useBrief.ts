import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { computerZone } from './brief-model'
import { dismissBrief, openedBrief, saveBriefPreferences } from './client'
import { bergaKeys, briefQuery } from './queries'

import type { BriefChange, BriefScope } from './brief-model'
import type { Brief } from './contract'

/** The person's notices and their writes; the first read sends this computer's time zone once. */
export function useBrief({ teamId, userId }: BriefScope, syncZone = false) {
  const brief = useQuery(briefQuery(teamId, userId), queryClient)
  const key = bergaKeys.brief(teamId, userId)
  const write = useMutation(
    {
      mutationFn: (change: BriefChange) => {
        if (change.kind === 'dismiss') return dismissBrief(teamId, change.id)
        if (change.kind === 'opened') return openedBrief(teamId, change.id)

        return saveBriefPreferences(teamId, change.prefs)
      },
      onSuccess: (next: Brief) => queryClient.setQueryData(key, next),
      onError: (error, change) => {
        if (change.kind !== 'opened') toast.apiError(t('Could not save'), error)
      },
    },
    queryClient,
  )
  const zoneSent = useRef(false)
  const { mutate } = write

  useEffect(() => {
    const data = brief.data
    const zone = computerZone()

    if (!syncZone || !data || data.preferencesSaved || zoneSent.current || !zone) return
    zoneSent.current = true
    if (zone !== data.preferences.timeZone) mutate({ kind: 'prefs', prefs: { timeZone: zone } })
  }, [brief.data, mutate, syncZone])

  return { brief, write }
}
