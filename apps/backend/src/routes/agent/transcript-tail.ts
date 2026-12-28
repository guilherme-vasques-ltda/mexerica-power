import { getConversationMessages } from '@/lib/agent/db'
import { withCurrentAgentNames } from '@/lib/agent/sender-names'

import { transcriptTailFrame } from './errors'

// Messages read back before a turn's own, to find the input it answered.
const TAIL_FRAME_WINDOW = 200
// Read first: the input is nearly always this close, and messages with tool output are large.
const FIRST_TAIL_FRAME_WINDOW = 10

/**
 * The `atlas-transcript-tail` frame for a turn that just stored `added` messages,
 * `count` in all, the newest at `lastIndex`. Reads the recent window, not a long
 * session's whole transcript, and nothing appended since: a shared chat, a queued
 * or steered message may already follow the turn.
 * The stored timestamps go too: download cards use them to stay with their turn.
 */
export async function storedTranscriptTail(
  sessionId: string,
  userId: string,
  teamId: string | undefined,
  { count, lastIndex }: { count: number; lastIndex: number },
  added: number,
): Promise<Record<string, unknown>> {
  const read = (window: number) =>
    getConversationMessages(sessionId, userId, {
      tail: added + window,
      beforeIndex: lastIndex + 1,
    })
  let recent = await read(FIRST_TAIL_FRAME_WINDOW)

  if (
    recent.length === added + FIRST_TAIL_FRAME_WINDOW &&
    !recent.slice(0, FIRST_TAIL_FRAME_WINDOW).some((message) => message.role === 'user')
  )
    recent = await read(TAIL_FRAME_WINDOW)
  const stored = await withCurrentAgentNames(recent, teamId)

  return transcriptTailFrame(stored, count - added, count - stored.length)
}
