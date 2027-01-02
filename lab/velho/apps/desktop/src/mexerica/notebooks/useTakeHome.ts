import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { centerKey } from '../memory-center/queries'

import { takeHomeBots } from './takeHome'

import type { TakeHomeBot } from './takeHome'

export type TakeHome = { bots: TakeHomeBot[]; onTake: (bot: TakeHomeBot) => void }

/**
 * Reads the notebook targets only while a post menu is open. Bound to the app's
 * query client, like other channel helpers, so the post list needs no provider.
 */
export function useTakeHome(
  teamId: string,
  userId: string,
  channelId: string,
  open: boolean,
): (messageId: string) => TakeHome | undefined {
  const key = centerKey({ teamId, userId })
  const targets = useQuery(
    {
      queryKey: [...key, { op: 'targets' }],
      queryFn: () => window.api.memoryCenter(teamId, { op: 'targets' }),
      enabled: open,
      networkMode: 'always',
      gcTime: 0,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
  const take = useMutation(
    {
      mutationFn: ({ bot, messageId }: { bot: TakeHomeBot; messageId: string }) =>
        window.api.memoryCenter(teamId, {
          op: 'takeHome',
          sourceChannelId: channelId,
          messageId,
          targetBotSessionId: bot.sessionId,
        }),
      networkMode: 'always',
      retry: false,
      onSuccess: (_result, { bot }) => {
        toast.success(t('Saved to the notebook of {bot}', { bot: bot.title }))
      },
      onError: (error) => {
        toast.apiError(t('Not saved to the notebook'), error)
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    },
    queryClient,
  )
  const bots = takeHomeBots(targets.data, channelId)

  return (messageId) =>
    bots.length
      ? {
          bots,
          onTake: (bot) => {
            take.mutate({ bot, messageId })
          },
        }
      : undefined
}
