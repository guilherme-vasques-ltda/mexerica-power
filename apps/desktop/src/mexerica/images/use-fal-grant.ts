import { useMutation, useQuery } from '@tanstack/react-query'

import { secretSavedReply } from '../../components/agent/panel/connectCardModel'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseFalGrant, parseFalGrants } from './contract'
import { imageProblem } from './problems'
import { change, imagesKey } from './use-images'

import type { FalGrant } from './contract'

type Place = { teamId: string; sessionId: string }

const grantsKey = (userId: string) => [...imagesKey(userId), 'grants'] as const

export const falGrantKey = (userId: string, { teamId, sessionId }: Place) =>
  [...grantsKey(userId), teamId, sessionId] as const

/** What the Bot reads once it is let in: how to use the key, which it never gets. */
export const falGrantedReply = (name: string) =>
  `${secretSavedReply(name)}Settings, and this Agent may use it. It is not in the Vault: send the requests with fal_key_use.`

/** What the yes means: the server holds the count, and only the Agent asks before each charge. */
export const falSpending = (count: number) =>
  t(
    'The Agent is told to ask for your approval in the chat, but Mexerica does not check each charge. It can send up to {count} requests per day.',
    { count },
  )

/** The Bots let into the key for their own requests; null on a server without it. */
export function useFalGrants(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: grantsKey(userId),
      queryFn: async () => parseFalGrants(await window.api.mexericaImages({ kind: 'grants' })),
      enabled: enabled && Boolean(userId),
    },
    queryClient,
  )
}

/** What the Bot of a conversation may do with the key; null when this person cannot let it in. */
export function useFalGrant(userId: string, place: Place | null) {
  return useQuery(
    {
      queryKey: falGrantKey(userId, place ?? { teamId: '', sessionId: '' }),
      queryFn: async (): Promise<FalGrant | null> =>
        place && parseFalGrant(await window.api.mexericaImages({ kind: 'grant', ...place })),
      enabled: Boolean(userId && place),
    },
    queryClient,
  )
}

/** Lets a Bot in, or takes it out. A key given along is saved in Settings first. */
export function useFalGrantChange(userId: string) {
  return useMutation(
    {
      mutationFn: async ({ key, ...grant }: Place & { allowed: boolean; key?: string }) => {
        if (key) await change(userId, { kind: 'saveKey', key })

        return parseFalGrant(await window.api.mexericaImages({ kind: 'setGrant', ...grant }))
      },
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change who uses the fal.ai key'), err, {
          safeDescription: imageProblem,
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: grantsKey(userId) }),
    },
    queryClient,
  )
}
