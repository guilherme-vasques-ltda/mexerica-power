// Puts the continuation of a turn that a usage limit or a full memory cut in the queue, where it waits.
import { usageTriesSpent } from '@/lib/agent/pending-message-types'
import { usageResetsAtOf } from '@/lib/agent/reply-failed'
import { requeueTurnQueue } from '@/lib/agent/session-released'
import {
  limitCutTurn,
  memoryCutTurn,
  turnActed,
  turnProduced,
} from '@/lib/claude-code-preview/runtime-refusal'
import { logError, logEvent } from '@/lib/observability'
import { fillTemplate, pushTemplate, savedLanguage } from '@/mexerica/push-copy'

import { CannotContinueError, continuationOf, stepsDone, timesCut } from './note'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** The errors of cut turns whose continuation waits in the queue: nobody else answers for them. */
const continued = new WeakSet<Error>()

export const continuesByItself = (error: Error) => {
  continued.add(error)
}

export const continuesAfterLimit = (error: unknown) =>
  error instanceof Error && continued.has(error)

/** One that fills the memory by itself would be cut for ever. */
const MEMORY_CUTS = 3

/** A delivery with its own rules on when it may run is only recorded as cut. */
export const mayContinue = (cut: PendingUserMessage) =>
  !cut.gateConsent &&
  !cut.rehearsal &&
  !cut.routineRecovery &&
  !cut.metadata?.botTopicRelay &&
  !usageTriesSpent(cut)

const asking = (memory: boolean, limited: boolean) => {
  if (memory) return 'memoryAskNotice'

  return limited ? 'limitAskNotice' : 'actedAskNotice'
}

/**
 * What the conversation says under the cut reply, in the person's language. A limit that renews goes
 * on by itself; any other failure after the agent acted waits for the person to ask.
 */
export async function continueAfterLimit(
  turn: {
    /** The conversation's owner, whose queue it is. */
    userId: string
    actorUserId: string
    teamId: string
    sessionId: string
    runtimeId?: string
    locale: string
  },
  cut: PendingUserMessage | undefined,
  steps: readonly { toolName: string }[],
  error: unknown,
): Promise<string | undefined> {
  if (!(error instanceof Error)) return undefined
  const lost = error instanceof CannotContinueError

  const memory = memoryCutTurn(error)
  const limited = lost || memory || limitCutTurn(error)

  if (!limited && !turnActed(error)) return undefined
  const language = (await savedLanguage(turn.actorUserId).catch(() => null)) ?? turn.locale
  const done = lost ? error.steps : stepsDone(steps)
  const ask = fillTemplate(pushTemplate(language, asking(memory, limited)), { steps: done || '–' })

  if (!limited || lost || !cut || !mayContinue(cut)) return ask
  if (memory && timesCut(cut.id) >= MEMORY_CUTS) return ask
  try {
    await requeueTurnQueue(
      turn.userId,
      turn.sessionId,
      [],
      continuationOf(
        { ...cut, actorUserId: cut.actorUserId ?? turn.actorUserId },
        pushTemplate(language, memory ? 'memoryContinueAsk' : 'limitContinueAsk'),
        done,
        { memory, unseen: memory && !turnProduced(error) },
      ),
      memory
        ? {}
        : { usage: { until: await usageResetsAtOf(turn).catch((): undefined => undefined) } },
    )
  } catch (failure) {
    logError('mexerica.limit_continuation.queue_failed', failure, { session_id: turn.sessionId })

    return ask
  }
  continued.add(error)
  logEvent('info', 'mexerica.limit_continuation.queued', { session_id: turn.sessionId, memory })

  return pushTemplate(language, memory ? 'memoryContinueNotice' : 'limitContinueNotice')
}
