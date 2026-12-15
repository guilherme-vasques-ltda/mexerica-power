import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { getConversationBySessionId } from './db'
import { systemSender } from './message-metadata'
import { requeueTurnQueue } from './session-released'
import { setTriggerExecutions } from './trigger-executions'
import { recordFailedFires } from './trigger-failed-runs'
import { keepUndelivered, LOST_TURN, runtimeRestarted, requeuedAfter } from './undelivered-send'

import type { DeliveredTo, startConversationTurn } from './conversation-turn'
import type { PendingUserMessage } from './pending-messages'

type ReportUndelivered = typeof reportDeliveryFailure extends (
  start: typeof startConversationTurn,
  ...args: infer Args
) => Promise<void>
  ? (...args: Args) => Promise<void>
  : never

export async function reportIfRestarted(
  report: ReportUndelivered,
  data: DeliveredTo,
  messages: PendingUserMessage[],
  unmarkRead: ((cutOff?: PendingUserMessage[]) => Promise<PendingUserMessage[]>) | undefined,
  finishReason: string,
): Promise<void> {
  try {
    if (!(await runtimeRestarted(data))) return
    const again = await requeuedAfter(data, messages, finishReason !== 'connection-lost')
    const [head, ...rest] = ((await unmarkRead?.(messages)) ?? messages).filter(again)

    await setTriggerExecutions(head ? [head, ...rest] : [], 'queued', { retry: true })
    await requeueTurnQueue(data.userId, data.targetSessionId, rest, head)
    // An answer in it was read: requeuedAfter said the cut, and it stays answered (#5109).
    await report(
      data,
      messages.filter((m) => !again(m)),
      LOST_TURN,
    )
  } catch (error) {
    logError('agent.thread.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
}

/**
 * The one rule for an accepted message: it runs as a turn of its target, or its
 * sender is told, once, that it did not. A thread message is answered in its
 * sender's thread; a person's send stays in the conversation, with the reason;
 * a channel's wake notice is a line in that channel; a Trigger's fire is
 * recorded on the Trigger, which has no sender to tell.
 */
export async function reportDeliveryFailure(
  start: typeof startConversationTurn,
  data: Omit<DeliveredTo, 'teamId'> & { teamId?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
  error?: unknown,
): Promise<void> {
  await setTriggerExecutions(messages, 'failed', {
    errorCode: error instanceof AppError ? error.code : 'turn_failed',
  })
  await recordFailedFires(error, messages)
  for (const message of messages) {
    const senderId = message.metadata?.sourceSessionId

    await keepUndelivered(data, message, reason, error)
    // Only an agent's message is answered. The answer is Nuphos's own notice,
    // never an agent's, so it is never reported back: threads cannot ping-pong.
    if (message.source !== 'agent.thread' || !senderId) continue
    const failed = (error: unknown) => {
      logError('agent.thread.undelivered_report_failed', error, {
        session_id: data.targetSessionId,
        source_session_id: senderId,
        message_id: message.id,
      })
    }

    try {
      const sender = await getConversationBySessionId(senderId)

      // The same owner and team the delivery was authorized for; an archived one is restored.
      if (
        sender?.userId !== data.userId ||
        !sender.teamId ||
        (data.teamId && sender.teamId !== data.teamId)
      )
        continue
      const excerpt = message.renderedText.slice(0, 200)
      const notice = `Your message to thread ${data.targetSessionId} ${reason} It began: "${excerpt}". Check that thread before resending anything, since work may be partly done. If its agent is unavailable, move it to a running agent (update_task runtimeId) first.`
      // Not awaited: this turn still holds its own target, and the sender may be busy.
      const result = await start(
        {
          ...data,
          teamId: sender.teamId,
          targetSessionId: senderId,
          messageId: randomUUID(),
          locale: data.locale ?? 'en',
        },
        sender,
        notice,
        'agent.resource',
        systemSender('nuphos', 'Nuphos', `/teams/${sender.teamId}/agent/${data.targetSessionId}`),
      )

      void result.run.catch(failed)
    } catch (error) {
      failed(error)
    }
  }
}
