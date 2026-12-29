// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { logEvent } from '@/lib/observability'
import { reopenHeld } from '@/mexerica/held-messages/store'
import { recordReadsDrop } from '@/mexerica/scheduled-gate/reads/drop'
import { liveReadsStands } from '@/mexerica/scheduled-gate/reads/delivery'

import { getConversationBySessionId } from './db'
import { agentTriggers } from './trigger-db'
import { triggerIdOf } from './trigger-missed-runs'

import type { PendingUserMessage } from './pending-messages'

export function scheduledTriggerOf(messages: PendingUserMessage[]) {
  const head = messages[0]

  return messages.length === 1 &&
    head?.scheduledTriggerId &&
    triggerIdOf(head) === head.scheduledTriggerId
    ? head.scheduledTriggerId
    : undefined
}

type Deps = {
  archived: (sessionId: string) => Promise<boolean>
  live: (
    triggerId: string,
    sessionId: string,
    manual?: boolean,
    scheduled?: boolean,
  ) => Promise<boolean>
  /** Mexerica (MEP-1558): a released message that will not run waits for its owner again. */
  reopen?: (messageId: string) => Promise<unknown>
  /** A fire a reads check let through: still allowed under the consent it passed with. */
  gate?: (
    triggerId: string,
    sessionId: string,
    consent: string,
    ownerUserId?: string,
  ) => Promise<boolean>
}

const deps: Deps = {
  archived: async (sessionId) => Boolean((await getConversationBySessionId(sessionId))?.archivedAt),
  live: async (triggerId, sessionId, manual, scheduled) =>
    Boolean(
      await agentTriggers().findOne(
        {
          _id: new ObjectId(triggerId),
          targetSessionId: sessionId,
          ...(manual ? {} : { enabled: true }),
          ...(scheduled ? { personalReads: { $ne: true } } : {}),
        },
        { projection: { _id: 1 } },
      ),
    ),
}

/** Drop stale Trigger deliveries without affecting human or other resource messages. */
export async function liveTriggerMessages(
  sessionId: string,
  messages: PendingUserMessage[],
  check: Deps = deps,
): Promise<PendingUserMessage[]> {
  if (!messages.some((message) => triggerIdOf(message))) return messages
  const archived = await check.archived(sessionId)
  const kept: PendingUserMessage[] = []

  for (const message of messages) {
    const id = triggerIdOf(message)
    const standing =
      !id ||
      (!archived &&
        (await check.live(id, sessionId, message.manualFire, message.scheduledTriggerId === id)) &&
        (!message.gateConsent ||
          (await (check.gate ?? liveReadsStands)(
            id,
            sessionId,
            message.gateConsent,
            message.actorUserId,
          ))))

    if (standing) kept.push(message)
    else {
      if (message.heldMessage) await (check.reopen ?? reopenHeld)(message.id)
      if (message.gateConsent) {
        await recordReadsDrop(id, message, 'check_not_standing')
        continue
      }
      logEvent('info', 'agent.trigger_fire.dropped', {
        session_id: sessionId,
        trigger_id: id,
        reason: archived ? 'task_archived' : 'trigger_inactive', // Deleted, disabled, moved to another Task or its check no longer stands.
      })
    }
  }

  return kept
}
