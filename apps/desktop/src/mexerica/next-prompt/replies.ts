import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { composerDraftKey } from '../../components/agent/panel/composerDrafts'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { useDismissedNextPrompt } from './offer'
import { useShowsNextPrompt } from './preference'

import type { ReplyPreferences, ReplySwitch } from '../../../shared/mexerica/reply-suggestions'
import type { AgentPersistedMessage } from '../../api'

/** What the person may answer to the Bot's newest message. */
export type ReplyOffer = { teamId: string; id: string; options: string[] }

/**
 * A chat just opened waits this long before asking, so passing by asks for nothing. A message that
 * arrives with the chat open is asked about at once: the server itself waits for the Bot to settle.
 */
const SETTLE_MS = 600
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
    // Keep the confirmation in its original team and account if Settings switches mid-save.
    mutationKey: queryKey,
    mutationFn: async (change: boolean | ReplyPreferences) => {
      if (typeof change === 'boolean') return window.api.mexericaSetReplySwitch(change)
      if (!teamId) throw new Error('Missing team')

      return window.api.mexericaSetReplyPreferences(teamId, change)
    },
    onSuccess: async (confirmed) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData<ReplySwitch | null>(queryKey, (now) => now && { ...now, ...confirmed })
    },
    onError: (error) => {
      if (invalidReplyInstructions(error)) return
      toast.apiError(t('Could not change suggested replies. Try again.'), error, {
        fallback: t('Check your connection and try again.'),
      })
    },
  })

  return {
    userId,
    query,
    value: query.data ?? null,
    saving: write.isPending,
    set: write.mutateAsync,
  }
}

export function invalidReplyInstructions(error: unknown) {
  return parseAtlasError(error).code === 'invalid_reply_instructions'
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
 * the chat waits for them: a question, an approval or a plan always comes first. While the Bot is
 * still `working` they are written, so they are ready when it finishes, and never shown.
 */
export function useReplySuggestions(
  teamId: string,
  channelId: string,
  messages: readonly AgentPersistedMessage[],
  { free, working }: { free: boolean; working: boolean },
): ReplyOffer | undefined {
  const userId = useCurrentUser()?.id
  const shows = useShowsNextPrompt()
  const { value } = useReplySwitch(free ? teamId : undefined)
  const newest = answerable(messages)
  const { dismissedId } = useDismissedNextPrompt(composerDraftKey(teamId, channelId))
  const id =
    free && shows && value?.enabled && value.ai === 'ready' && newest !== dismissedId
      ? newest
      : undefined
  const [settled, setSettled] = useState<string>()

  const open = useRef<string>(undefined)
  const loaded = messages.length > 0

  useEffect(() => {
    if (!loaded) return
    const arrived = open.current === channelId

    open.current = channelId
    if (!newest) return
    const timer = setTimeout(() => setSettled(newest), arrived ? 0 : SETTLE_MS)

    return () => clearTimeout(timer)
  }, [channelId, loaded, newest])
  const { data } = useQuery({
    queryKey: queryKeys.replySuggestions(
      teamId,
      userId ?? '',
      channelId,
      id ?? '',
      value?.revision,
    ),
    queryFn: () => window.api.mexericaReplySuggestions(channelId, id!),
    enabled: Boolean(id) && settled === id,
    staleTime: Infinity,
    retry: false,
  })

  if (!id || working || data?.messageId !== id || data.suggestions.length === 0) return undefined

  return { teamId, id, options: data.suggestions.slice(0, MAX_OPTIONS) }
}
