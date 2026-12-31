// A prompt whose connection dropped, and whether its agent ever had it.
import { logError } from '@/lib/observability'

import { conversationStoppedSince } from './db'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

export const NEVER_DELIVERED = 'was not sent: the runtime restarted before the agent received it.'

/** A prompt whose connection dropped, and how its messages wait again if it never ran. */
export type LostPrompt = {
  id: string
  sentAt: Date
  /** The runtime process it was written to, which can say it never arrived. */
  sentTo?: string
  /** True when that leaves nothing to tell its sender. */
  putBack: () => Promise<boolean>
}

/**
 * Takes a prompt back from the runtime, which gives it up once and then never hands it to the
 * agent. `undelivered` when it may be sent again, `stopped` when a person stopped it meanwhile, and
 * `taken` for everything short of proof: no answer, an older runtime, or a Stop that cannot be read.
 */
export async function reclaimLostPrompt(
  { client, openabSessionId }: Pick<TeamSession, 'client' | 'openabSessionId'>,
  sessionId: string,
  lost: LostPrompt | undefined,
): Promise<'undelivered' | 'stopped' | 'taken'> {
  if (
    !lost ||
    !(await client.reclaimPrompt(openabSessionId, lost.id, lost.sentTo).catch(() => false))
  )
    return 'taken'
  try {
    return (await conversationStoppedSince(sessionId, lost.sentAt)) ? 'stopped' : 'undelivered'
  } catch (error) {
    logError('agent.chat.stop_record_unread', error, { session_id: sessionId })

    return 'taken'
  }
}
