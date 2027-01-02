import { useMemo, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { failureOf } from '../../lib/runtimeExecution'

import { BotChatFailure } from './BotChatFailure'
import { runtimeFailureReason } from './reason'
import { unansweredPost } from './unansweredPost'

import type { AgentPersistedMessage } from '../../api'
import type { TimelineRow } from '../../components/channels/ChannelMessages'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const NONE: TimelineRow[] = []

/**
 * The line a Bot's chat shows under a message its Bot could not answer, with Try again.
 * The Bot's own conversation stores the failure; its chat (a channel) is sent none, so the
 * line is read from the Bot's run, as the alert in the chat list is.
 */
export function useBotChatFailure(
  botState: RuntimeExecution | undefined,
  messages: AgentPersistedMessage[],
  viewerId: string,
  send: ((text: string) => void) | undefined,
  /** The messages without those still on their way, which a chat opened again shows too. */
  stored = messages,
  /** False while the chat is being read: an empty list then says nothing about its posts. */
  loaded = true,
): TimelineRow[] {
  const reason = runtimeFailureReason(botState)
  const post = useMemo(() => unansweredPost(messages, viewerId), [messages, viewerId])
  // A failed request belongs to the post that was the latest when it failed: a message sent
  // after it has not failed yet, even while the run still reports the earlier failure.
  const failure = failureOf(botState)
  const [seen, setSeen] = useState(() => ({
    failure,
    loaded,
    postId: unansweredPost(stored, viewerId)?.id,
  }))

  if (seen.failure !== failure) setSeen({ failure, loaded, postId: post?.id })
  else if (loaded && !seen.loaded)
    setSeen({ failure, loaded, postId: unansweredPost(stored, viewerId)?.id })
  const retry = useStableCallback(() => {
    if (post?.resend) send?.(post.resend)
  })
  // Every message waits for memory and starts by itself: sent again, it would be answered twice.
  const waits = reason === 'memory'
  const shown = reason && post && (waits || !failure || seen.postId === post.id) ? post : undefined
  const canRetry = Boolean(send && shown?.resend && !waits)
  // A new Bot's first turn, its introduction, no person wrote: its chat is empty, and nobody
  // else would say why (MEP-559).
  const opening = reason && loaded && messages.length === 0

  return useMemo(
    () =>
      reason && shown
        ? [
            {
              at: shown.at + 1,
              key: `bot-failure-${shown.id}`,
              node: <BotChatFailure reason={reason} onRetry={canRetry ? retry : undefined} />,
            },
          ]
        : opening
          ? [
              {
                at: Number.MAX_SAFE_INTEGER,
                key: 'bot-failure-opening',
                node: <BotChatFailure reason={reason} />,
              },
            ]
          : NONE,
    [reason, shown, canRetry, retry, opening],
  )
}
