// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { getConversationBySessionId } from './db'
import { agentTriggers } from './trigger-db'
import { setTriggerExecutions } from './trigger-executions'
import { resolveExecutionAuthorization, TRIGGER_PAUSED } from './trigger-executor-authorization'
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
  live: (triggerId: string, sessionId: string, allowDisabled?: boolean) => Promise<boolean>
}

const deps: Deps = {
  archived: async (sessionId) => Boolean((await getConversationBySessionId(sessionId))?.archivedAt),
  live: async (triggerId, sessionId, allowDisabled) =>
    Boolean(
      await agentTriggers().findOne(
        {
          _id: new ObjectId(triggerId),
          targetSessionId: sessionId,
          ...(allowDisabled ? {} : { enabled: true }),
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

    const allowDisabled = message.triggerContexts?.every((stamp) => stamp.allowDisabled === true)

    if (!id || (!archived && (await check.live(id, sessionId, allowDisabled)))) kept.push(message)
    else {
      await setTriggerExecutions([message], 'cancelled')
      logEvent('info', 'agent.trigger_fire.dropped', {
        session_id: sessionId,
        trigger_id: id,
        reason: archived ? 'task_archived' : 'trigger_inactive', // Deleted, disabled or moved to another Task.
      })
    }
  }

  return kept
}

type TriggerAuthorization = { trigger: Awaited<ReturnType<typeof loadLiveTrigger>>; error?: string }

async function loadLiveTrigger(id: string, sessionId: string, allowDisabled: boolean) {
  return agentTriggers().findOne({
    _id: new ObjectId(id),
    targetSessionId: sessionId,
    ...(allowDisabled ? {} : { enabled: true }),
  })
}

/** A fire whose Trigger was just paused is dropped alone; the rest of its batch still runs. */
async function authorizedTrigger(
  sessionId: string,
  id: string,
  allowDisabled: boolean,
): Promise<TriggerAuthorization> {
  const trigger = await loadLiveTrigger(id, sessionId, allowDisabled)

  try {
    if (trigger?.teamId) await resolveExecutionAuthorization(trigger)
  } catch (error) {
    if (!(error instanceof AppError) || !TRIGGER_PAUSED.has(error.code)) throw error
    logEvent('info', 'agent.trigger_fire.dropped', {
      session_id: sessionId,
      trigger_id: id,
      reason: error.code,
    })

    return { trigger: null, error: error.code }
  }

  return { trigger }
}

/** Recheck queued snapshots against live authorization and preserve the strictest restriction. */
export async function refreshTriggerPolicies(sessionId: string, messages: PendingUserMessage[]) {
  const current = new Map<string, TriggerAuthorization>()
  const kept: PendingUserMessage[] = []

  for (const message of messages) {
    const id = triggerIdOf(message)

    if (!id) {
      kept.push(message)
      continue
    }
    const allowDisabled =
      message.triggerContexts?.every((stamp) => stamp.allowDisabled === true) ?? false
    const key = `${id}:${String(allowDisabled)}`

    if (!current.has(key)) current.set(key, await authorizedTrigger(sessionId, id, allowDisabled))
    const { trigger, error } = current.get(key) ?? { trigger: null }

    if (!trigger) {
      await setTriggerExecutions([message], 'cancelled', error ? { errorCode: error } : undefined)
      continue
    }
    const readOnly =
      message.triggerReadOnly ||
      trigger.readOnly === true ||
      message.triggerContexts?.some((stamp) => stamp.readOnly)

    kept.push(readOnly ? { ...message, triggerReadOnly: true } : message)
  }

  return kept
}
