import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useReducer } from 'react'

import { activeSilence } from '../../../../../packages/notice-rule/src/notice-rule.ts'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import type {
  SilenceChoice,
  SilencedUntil,
} from '../../../../../packages/notice-rule/src/notice-rule.ts'
import type { NoticeSilence } from '../../../shared/mexerica/notice-silence.ts'

export const noticeSilenceKey = ['mexerica', 'notice-silence'] as const

/** The person's silence; an older server answers `supported: false` and nothing is offered. */
export function useNoticeSilence(inBackground = false) {
  return useQuery(
    {
      queryKey: noticeSilenceKey,
      queryFn: (): Promise<NoticeSilence> => window.api.mexericaNoticeSilence({ type: 'read' }),
      retry: false,
      refetchInterval: inBackground ? 15_000 : false,
      refetchIntervalInBackground: inBackground,
    },
    queryClient,
  )
}

export function useSetNoticeSilence() {
  return useMutation(
    {
      mutationFn: (choice: SilenceChoice | 'off') =>
        window.api.mexericaNoticeSilence({
          type: 'set',
          choice,
          timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      onSuccess: (saved) => queryClient.setQueryData<NoticeSilence>(noticeSilenceKey, saved),
      onError: (error) =>
        toast.apiError(t('Could not save the setting'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
}

/** The silence in force now; the screen turns itself back when it ends. */
export function useActiveSilence(saved: SilencedUntil): SilencedUntil {
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  const active = activeSilence(saved, new Date())

  useEffect(() => {
    const left = active === null ? NaN : Date.parse(active) - Date.now()

    if (Number.isNaN(left)) return
    const timer = setTimeout(refresh, left + 50)

    return () => clearTimeout(timer)
  }, [active])

  return active
}
