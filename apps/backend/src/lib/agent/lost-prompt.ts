// A prompt whose connection dropped, and whether its agent ever had it.
import { logError } from '@/lib/observability'

import { conversationStoppedSince } from './db'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

export const NEVER_DELIVERED = 'was not sent: the runtime restarted before the agent received it.'

/** What became of it: see `lostTurnFate`. */
export type TurnFate = 'restarted' | 'unstarted' | 'undelivered' | 'kept' | 'unknown'

/** A prompt whose connection dropped, and how its messages wait again if it never ran. */
export type LostPrompt = {
  id: string
  sentAt: Date
  /** The runtime process it was written to, which can say it never arrived. */
  sentTo?: string
  /** True when that leaves nothing to tell its sender. */
  putBack: () => Promise<boolean>
  /** Mexerica (MEP-3161): has it answered again, for an agent that had begun nothing of it. */
  askAgain?: () => Promise<boolean>
}

/**
 * Takes a prompt back from the runtime, which gives it up once and then never hands it to the
 * agent. `undelivered` when it may be sent again, `stopped` when a person stopped it meanwhile, and
 * `taken` for everything short of proof, as a Stop that cannot be read. Rejects when the runtime
 * gives no answer.
 */
export async function reclaimLostPrompt(
  { client, openabSessionId }: Pick<TeamSession, 'client' | 'openabSessionId'>,
  sessionId: string,
  lost: LostPrompt | undefined,
): Promise<'undelivered' | 'stopped' | 'taken'> {
  if (!lost || !(await client.reclaimPrompt(openabSessionId, lost.id, lost.sentTo))) return 'taken'
  try {
    return (await conversationStoppedSince(sessionId, lost.sentAt)) ? 'stopped' : 'undelivered'
  } catch (error) {
    logError('agent.chat.stop_record_unread', error, { session_id: sessionId })

    return 'taken'
  }
}

/**
 * Mexerica (MEP-3161): takes the agent's proof that it had begun no tool of a prompt it was
 * answering when it stopped. True once; false for everything short of proof, and after a Stop.
 */
export async function takeUnstarted(
  { client, openabSessionId }: Pick<TeamSession, 'client' | 'openabSessionId'>,
  sessionId: string,
  lost: Pick<LostPrompt, 'id' | 'sentAt' | 'askAgain'> | undefined,
): Promise<boolean> {
  if (!lost?.askAgain) return false
  try {
    return (
      (await client.reclaimPrompt(openabSessionId, lost.id, undefined, true)) &&
      !(await conversationStoppedSince(sessionId, lost.sentAt))
    )
  } catch (error) {
    logError('mexerica.answer_again.proof_unread', error, { session_id: sessionId })

    return false
  }
}
