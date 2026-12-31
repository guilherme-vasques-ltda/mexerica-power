// A computer that paused by itself gives its place in the team's plan back, and another of the
// team's computers may take it. A person's send is refused at once, with the reason. A schedule's
// run and the answer to an approval card have nobody there to send them again, so they wait in
// the queue for a while; a run the plan refuses for good is said once in its conversation.
import { appendConversationMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { isLateApprovalNotice } from '@/mexerica/decision-cards/store'
import { accountLanguage, fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Long enough for another computer nobody uses to pause (box-idle/policy PLAN_IDLE_MS). */
export const SLOT_WAIT_MS = 15 * 60_000

const planRefused = (error: unknown): error is AppError =>
  error instanceof AppError && error.code === 'box_vcpu_limit'

/** Whether what is next in the queue waits for another computer to pause instead of failing now. */
export const waitsForSlot = (error: unknown, head: readonly PendingUserMessage[]) =>
  planRefused(error) &&
  (error.details as { slotTaken?: boolean } | undefined)?.slotTaken === true &&
  head.length > 0 &&
  head.every(
    (message) =>
      (triggerIdOf(message) !== undefined || isLateApprovalNotice(message)) &&
      Date.now() - Date.parse(message.receivedAt) < SLOT_WAIT_MS,
  )

/** Says in the conversation which scheduled runs did not happen. They have already left the queue. */
export async function noteRefusedFires(
  error: unknown,
  { sessionId, userId, teamId }: Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>,
  taken: readonly PendingUserMessage[],
): Promise<void> {
  const fires = taken.filter((message) => triggerIdOf(message) !== undefined)

  if (!planRefused(error) || !teamId || fires.length === 0) return
  try {
    const template = pushTemplate(await accountLanguage(userId), 'noBoxSlotNotice')

    await appendConversationMessages({
      sessionId,
      userId,
      teamId,
      messages: fires.map(({ id, metadata }) => ({
        id: `${id}-undelivered`,
        role: 'user',
        parts: [
          {
            type: 'text',
            text: fillTemplate(template, { name: metadata?.sender?.displayName ?? '' }),
          },
        ],
        metadata: systemSender('nuphos', 'Nuphos'),
      })),
    })
  } catch (cause) {
    logError('agent.trigger.refused_note_failed', cause, { session_id: sessionId })
  }
}
