// A channel's couldn't-reply records as timeline lines, only for an app that asks (MEP-430).
// Announced as `channelReplyFailures` on /agent/bots/capabilities; an app that does not ask, or
// an older one, gets the timeline it always got.
import { isFailureReason } from './reason'

import type { ConversationTimelineEvent } from '@/lib/agent/db/timeline-events'

/** What this server supports: an older server has no such key, and the app does not ask. */
export const replyFailureCapabilities = () => ({ channelReplyFailures: true as const })

/** Whether the read asked for them: `?replyFailures=include`. */
export const wantsReplyFailures = (query: string | undefined) => query === 'include'

/**
 * Each agent's latest failed reply in the channel, with its reason code. A record from before
 * the code, or one whose stored reason is not a code, reads as `unknown`; one that names no
 * agent is left out. `guest` marks a teammate's Bot, one of `guests` in this chat (MEP-207).
 */
export function replyFailureLines(
  events: readonly ConversationTimelineEvent[] = [],
  guests: readonly string[] = [],
) {
  return events.flatMap((event) =>
    event.kind === 'agent_reply_failed' && event.agentId
      ? [
          {
            kind: event.kind,
            at: event.at.toISOString(),
            text: 'A Bot could not reply.',
            agentId: event.agentId,
            reason: isFailureReason(event.reason) ? event.reason : ('unknown' as const),
            ...(event.cause === 'context_too_long' ? { cause: event.cause } : {}),
            ...(guests.includes(event.agentId) ? { guest: true as const } : {}),
          },
        ]
      : [],
  )
}
