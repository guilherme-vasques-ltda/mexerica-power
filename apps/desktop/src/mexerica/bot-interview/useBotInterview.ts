import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { setChatInstructions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { getLocale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { refusalText } from './texts'

import type {
  Interview,
  InterviewBotRef,
  InterviewCase,
  InterviewList,
  InterviewVerdict,
} from '../../../shared/mexerica/bot-interview'

const POLL_MS = 1500

function explain(title: string, error: unknown) {
  const known = refusalText(parseAtlasError(error).code)

  if (known) toast.error(title, known)
  else toast.apiError(title, error)
}

/** A Bot's cases as the server keeps them, and everything a person does with them. */
export function useBotInterview({ teamId, sessionId }: InterviewBotRef) {
  const bot = { teamId, sessionId }
  const key = [...queryKeys.team(teamId), 'bot-interview', sessionId]
  const list = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.mexericaBotInterviews(bot),
      // Private, and it changes on other devices: read on opening, not kept after.
      staleTime: 0,
      gcTime: 0,
      refetchInterval: ({ state }) =>
        state.data?.items.some(({ status }) => status === 'running') ? POLL_MS : false,
    },
    queryClient,
  )

  function put(item: Interview) {
    queryClient.setQueryData<InterviewList>(key, (now) => {
      const items = now?.items ?? []

      return {
        supported: now?.supported ?? true,
        items: items.some(({ id }) => id === item.id)
          ? items.map((one) => (one.id === item.id ? item : one))
          : [item, ...items],
      }
    })
  }

  const suggest = useMutation(
    {
      mutationFn: () => window.api.mexericaSuggestInterviews({ ...bot, locale: getLocale() }),
      onError: (error) => explain(t('Could not suggest cases'), error),
    },
    queryClient,
  )
  const start = useMutation(
    {
      mutationFn: ({ title, prompt, watch }: InterviewCase) =>
        window.api.mexericaStartInterview({
          ...bot,
          id: crypto.randomUUID(),
          title,
          prompt,
          watch,
        }),
      onSuccess: put,
      onError: (error) => {
        explain(t('Could not start the case'), error)
        void list.refetch()
      },
    },
    queryClient,
  )
  const cancel = useMutation(
    {
      mutationFn: (id: string) => window.api.mexericaCancelInterview({ ...bot, id }),
      onSuccess: put,
      onError: (error) => explain(t('Could not stop the case'), error),
    },
    queryClient,
  )
  const review = useMutation(
    {
      mutationFn: (verdict: { id: string; verdict: InterviewVerdict; note?: string }) =>
        window.api.mexericaReviewInterview({ ...bot, ...verdict }),
      onSuccess: put,
      onError: (error) => explain(t('Could not save your verdict'), error),
    },
    queryClient,
  )
  const adjust = useMutation(
    {
      mutationFn: (request: { id: string; note: string }) =>
        window.api.mexericaAdjustInterview({ ...bot, ...request }),
      onSettled: () => void list.refetch(),
      onError: (error) => explain(t('Could not write the new instructions'), error),
    },
    queryClient,
  )
  /** Saves the new text as any other edit; the case then runs again with it. */
  const accept = useMutation(
    {
      mutationFn: async (instructions: string) => {
        const saved = await api.agentSetBotInstructions(sessionId, instructions, teamId)

        await setChatInstructions(queryClient, teamId, sessionId, saved.instructions)
      },
      onError: (error) => toast.apiError(t('Could not save Bot'), error),
    },
    queryClient,
  )

  return { list, suggest, start, cancel, review, adjust, accept }
}

export type BotInterviewActions = ReturnType<typeof useBotInterview>
