import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { useShowsNextPrompt } from './preference'

import type { ReplySwitch } from '../../../shared/mexerica/reply-suggestions'
import type { AgentPersistedMessage } from '../../api'

/** What the person may answer to the Bot's newest message. */
export type ReplyOffer = { teamId: string; id: string; options: string[] }

/** A Bot may write several messages in a row: only one that stays the newest is asked about. */
const SETTLE_MS = 1200
/** Opening an old chat asks for nothing. */
const FRESH_MS = 24 * 60 * 60 * 1000
const MAX_OPTIONS = 3

/** The person's own switch, kept by their server; null while unknown or on an older server. */
export function useReplySwitch(teamId: string | undefined) {
  const userId = useCurrentUser()?.id
  const client = useQueryClient()
  const queryKey = queryKeys.replySwitch(teamId ?? '', userId ?? '')
  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<ReplySwitch | null> =>
      (await window.api.mexericaReplySwitch?.(teamId!)) ?? null,
    enabled: Boolean(teamId && userId),
    staleTime: 60_000,
    retry: false,
  })
  const write = useMutation({
    mutationFn: (enabled: boolean) => window.api.mexericaSetReplySwitch(enabled),
    onSuccess: ({ enabled }) =>
      client.setQueryData<ReplySwitch | null>(queryKey, (now) => now && { ...now, enabled }),
    onError: () => toast.error(t('Could not change suggested replies. Try again.')),
  })

  return { value: query.data ?? null, saving: write.isPending, set: write.mutateAsync }
}

/** The Bot's newest message, when it is the last thing said and recent. */
export function answerable(
  messages: readonly AgentPersistedMessage[],
  now = Date.now(),
): string | undefined {
  const last = messages.at(-1)

  if (last?.metadata?.sender.type !== 'agent') return undefined

  return now - Date.parse(last.metadata.sentAt) < FRESH_MS ? last.id : undefined
}

/**
 * Suggested replies for the person's private chat with their Bot. `free` says nothing else in
 * the chat waits for them: a question, an approval or a plan always comes first.
 */
export function useReplySuggestions(
  teamId: string,
  channelId: string,
  messages: readonly AgentPersistedMessage[],
  free: boolean,
): ReplyOffer | undefined {
  const userId = useCurrentUser()?.id
  const shows = useShowsNextPrompt()
  const { value } = useReplySwitch(free ? teamId : undefined)
  const id =
    free && shows && value?.enabled && value.ai === 'ready' ? answerable(messages) : undefined
  const [settled, setSettled] = useState<string>()

  useEffect(() => {
    if (!id) return
    const timer = setTimeout(() => setSettled(id), SETTLE_MS)

    return () => clearTimeout(timer)
  }, [id])
  const { data } = useQuery({
    queryKey: queryKeys.replySuggestions(teamId, userId ?? '', channelId, id ?? ''),
    queryFn: () => window.api.mexericaReplySuggestions(channelId, id!),
    enabled: Boolean(id) && settled === id,
    staleTime: Infinity,
    retry: false,
  })

  if (!id || data?.messageId !== id || data.suggestions.length === 0) return undefined

  return { teamId, id, options: data.suggestions.slice(0, MAX_OPTIONS) }
}
