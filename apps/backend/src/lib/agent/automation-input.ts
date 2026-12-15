// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseMessageMetadata } from './message-metadata'
import { AUTOPILOT_AUTO_SENDER_ID, SCHEDULED_WORK_SENDER } from './message-system-sender'
import { triggerIdOf } from './trigger-missed-runs'

import type { PendingUserMessage } from './pending-message-types'

const objectId = (id: string) => /^[\da-f]{24}$/i.test(id)

/** Attribution authored by the producers and preserved when their messages are queued. */
export function isAutomationInput(metadata: unknown, scheduledTriggerId?: string): boolean {
  if (metadata === undefined) return Boolean(scheduledTriggerId && objectId(scheduledTriggerId))
  const parsed = parseMessageMetadata(metadata)

  if (!parsed) return false
  if (parsed.source === 'agent.thread') return true
  if (parsed.source !== 'agent.resource') return false
  const { id } = parsed.sender

  return (
    triggerIdOf({ source: parsed.source, metadata: parsed }) !== undefined ||
    (id.startsWith(SCHEDULED_WORK_SENDER) && objectId(id.slice(SCHEDULED_WORK_SENDER.length))) ||
    id === AUTOPILOT_AUTO_SENDER_ID
  )
}

export function isAutomationQueueEntry(entry: PendingUserMessage): boolean {
  if (entry.chat || entry.answers) return false

  return isAutomationInput(
    entry.metadata,
    entry.source === 'agent.resource' ? entry.scheduledTriggerId : undefined,
  )
}
