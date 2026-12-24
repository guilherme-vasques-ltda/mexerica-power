import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { ChatSummary, ChatSummarySource } from '../../../shared/mexerica/chat-summary'

export type SummaryProblem =
  'empty' | 'unsupported' | 'no_ai' | 'ai_unavailable' | 'limit' | 'closed' | 'gone' | 'failed'

const REASONS: Record<string, SummaryProblem> = {
  chat_summary_empty: 'empty',
  chat_summary_unsupported: 'unsupported',
  chat_summary_no_ai: 'no_ai',
  chat_summary_ai_unavailable: 'ai_unavailable',
  chat_summary_limit: 'limit',
  not_found: 'closed',
}
const problemOf = (error: unknown): SummaryProblem =>
  REASONS[parseAtlasError(error).code ?? ''] ?? 'failed'

/** Whether to offer summaries: never on a server that has none. */
export function useChatSummaryAvailable(): boolean {
  const userId = useCurrentUser()?.id
  const { data } = useQuery({
    queryKey: queryKeys.chatSummaryAvailable(userId),
    queryFn: async () => (await window.api.mexericaChatSummaryAvailable?.()) ?? false,
    enabled: Boolean(userId),
    staleTime: Infinity,
    retry: false,
  })

  return data === true
}

/**
 * The summary of one conversation, kept only while its header is on screen. Its sources are checked
 * with the server again before they are shown or opened: an entry goes with any message it came
 * from, and all of it goes with the person's access.
 */
export function useChatSummary(teamId: string, sessionId: string) {
  const [summary, setSummary] = useState<ChatSummary | null>(null)
  const [problem, setProblem] = useState<SummaryProblem | null>(null)
  const { mutate, isPending } = useMutation({
    mutationFn: () => window.api.mexericaChatSummary(teamId, sessionId, locale),
    onMutate: () => {
      setSummary(null)
      setProblem(null)
    },
    onSuccess: (made) => {
      if (made.sessionId === sessionId) setSummary(made)
      else setProblem('failed')
    },
    onError: (error) => setProblem(problemOf(error)),
  })

  /** Drops what lost its message. Whether `source` can still be opened. */
  async function check(source?: ChatSummarySource): Promise<boolean> {
    if (!summary) return false
    const ids = [
      ...new Set(summary.items.flatMap((item) => item.sources.map(({ messageId }) => messageId))),
    ]

    try {
      const { messageIds } = await window.api.mexericaChatSummarySources(teamId, sessionId, ids)
      const there = new Set(messageIds)
      const items = summary.items.filter((item) =>
        item.sources.every(({ messageId }) => there.has(messageId)),
      )

      if (items.length === 0) {
        setSummary(null)
        setProblem('gone')
      } else if (items.length < summary.items.length)
        setSummary((now) => (now === summary ? { ...summary, items } : now))

      return source !== undefined && there.has(source.messageId)
    } catch (error) {
      setSummary(null)
      setProblem(problemOf(error))

      return false
    }
  }

  return { summary, problem, pending: isPending, ask: () => mutate(), check }
}
