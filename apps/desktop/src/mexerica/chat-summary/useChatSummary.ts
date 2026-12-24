import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { useAgentChanges } from '../../components/channels/agentChanges'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { ChatSummary, ChatSummarySource } from '../../../shared/mexerica/chat-summary'

export type SummaryProblem =
  | 'empty'
  | 'unsupported'
  | 'no_ai'
  | 'ai_unavailable'
  | 'limit'
  | 'busy'
  | 'closed'
  | 'gone'
  | 'failed'
/** `unknown` when the server did not answer: nothing is opened or copied, and nothing is dropped. */
export type SummaryCheck = 'holds' | 'changed' | 'unknown'

const REASONS: Record<string, SummaryProblem> = {
  chat_summary_empty: 'empty',
  chat_summary_unsupported: 'unsupported',
  chat_summary_no_ai: 'no_ai',
  chat_summary_ai_unavailable: 'ai_unavailable',
  chat_summary_limit: 'limit',
  chat_summary_busy: 'busy',
  not_found: 'closed',
}
const problemOf = (error: unknown): SummaryProblem =>
  REASONS[parseAtlasError(error).code ?? ''] ?? 'failed'
/** With these there is nothing left that the person may still read. */
const DROPS: ReadonlySet<SummaryProblem> = new Set(['empty', 'closed'])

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
 * with the server again when it is opened again, before a source is opened or a text copied, and
 * when the server says that the conversation changed while the summary is open: an entry goes with
 * any message it came from that is gone or has another text, and all of it goes with the person's
 * access. Asking again keeps the summary there is until a new one replaces it.
 */
export function useChatSummary(teamId: string, sessionId: string, open: boolean) {
  const [{ summary, problem }, setShown] = useState<{
    summary?: ChatSummary
    problem?: SummaryProblem
  }>({})
  const { mutate, isPending } = useMutation({
    mutationFn: () => window.api.mexericaChatSummary(teamId, sessionId, locale),
    onMutate: () => setShown((now) => ({ summary: now.summary })),
    onSuccess: (made) =>
      setShown(made.sessionId === sessionId ? { summary: made } : { problem: 'failed' }),
    onError: (error) => {
      const reason = problemOf(error)

      setShown((now) => ({
        summary: DROPS.has(reason) ? undefined : now.summary,
        problem: reason,
      }))
    },
  })

  /** Drops what no longer holds. Whether `source`, or without one the whole summary, still does. */
  async function check(source?: ChatSummarySource): Promise<SummaryCheck> {
    if (!summary) return 'changed'
    const cited = new Map(
      summary.items.flatMap((item) =>
        item.sources.map(({ messageId, revision }) => [messageId, revision] as const),
      ),
    )
    // Only over what was checked: the person may have asked again meanwhile.
    const show = (next: { summary: ChatSummary } | { problem: SummaryProblem }) =>
      setShown((now) => (now.summary === summary ? next : now))

    try {
      const { messageIds } = await window.api.mexericaChatSummarySources(
        teamId,
        sessionId,
        [...cited].map(([messageId, revision]) => ({ messageId, revision })),
      )
      const there = new Set(messageIds)
      const items = summary.items.filter((item) =>
        item.sources.every(({ messageId }) => there.has(messageId)),
      )

      if (items.length === 0) show({ problem: 'gone' })
      else if (items.length < summary.items.length) show({ summary: { ...summary, items } })

      const holds = source ? there.has(source.messageId) : items.length === summary.items.length

      return holds ? 'holds' : 'changed'
    } catch (error) {
      if (problemOf(error) !== 'closed') return 'unknown'
      show({ problem: 'closed' })

      return 'changed'
    }
  }

  const following = open && summary !== undefined
  const recheck = useEffectEvent(() => check())

  useAgentChanges(teamId)
  useEffect(() => {
    if (!following) return
    let checking = false
    let again = false
    // One check at a time: a reply being written changes the conversation many times.
    const run = async () => {
      again = checking
      if (checking) return
      checking = true
      await recheck()
      checking = false
      if (again) void run()
    }
    const stop = window.api.onAgentChanges((change) => {
      if (change.teamId !== teamId || change.connected === false) return
      if (change.sessionId === null || change.sessionId === sessionId) void run()
    })

    return () => {
      again = false
      checking = true
      stop()
    }
  }, [following, teamId, sessionId])

  return { summary, problem, pending: isPending, ask: () => mutate(), check }
}
