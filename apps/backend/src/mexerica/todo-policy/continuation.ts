import { ObjectId } from 'mongodb'

import { AUTOPILOT_AUTO_SENDER_ID, SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { logEvent } from '@/lib/observability'
import { reminders } from '@/lib/agent/reminders'
import { isReportedPlanPart } from '@/lib/agent/reported-plan'
import { todoNeedsLogin } from '@/lib/agent/todos'

import { automaticFollowupStop, MAX_CONSECUTIVE_EMPTY_FOLLOWUPS } from './policy'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Input = { metadata?: MessageMetadata }
type Scope = Pick<AgentConversation, 'teamId' | 'userId' | 'sessionId'>
type Message = Pick<AgentMessage, 'role' | 'parts' | 'metadata' | 'turnOrigin'>
type IsFollowup = (input: Input) => boolean

/** The reminder a message was delivered for, when it is scheduled work. */
export function alarmId(input: Input) {
  const sender = input.metadata?.sender

  if (sender?.type !== 'system' || !sender.id.startsWith(SCHEDULED_WORK_SENDER)) return
  const id = sender.id.slice(SCHEDULED_WORK_SENDER.length)

  if (/^[\da-f]{24}$/i.test(id)) return id
}

function isAutopilot(input: Input) {
  const sender = input.metadata?.sender

  return sender?.type === 'system' && sender.id === AUTOPILOT_AUTO_SENDER_ID
}

export async function followupInputs(scope: Scope, inputs: Input[]): Promise<IsFollowup> {
  const { teamId, userId, sessionId } = scope
  const ids = [...new Set(inputs.map(alarmId).filter((id) => id !== undefined))]
  const rows = ids.length
    ? await reminders()
        .find(
          {
            teamId,
            userId,
            sessionId,
            _id: { $in: ids.map((id) => new ObjectId(id)) },
            kind: 'alarm',
            dedupeKey: { $regex: '^todo-[0-9a-f]{24}$' },
          },
          { projection: { _id: 1 } },
        )
        .toArray()
    : []
  const lookup = new Set(rows.map((row) => row._id.toHexString()))

  return (input) => isAutopilot(input) || lookup.has(alarmId(input) ?? '')
}

function hasToolCall(parts: unknown[]) {
  return parts.some((part) => {
    if (!part || typeof part !== 'object' || isReportedPlanPart(part)) return false
    const { type, toolCallId } = part as { type?: string; toolCallId?: string }

    return (
      typeof type === 'string' &&
      (type.startsWith('tool-') || type === 'dynamic-tool') &&
      typeof toolCallId === 'string'
    )
  })
}

export function emptyFollowups(messages: Message[], isFollowup: IsFollowup): number {
  let empty = 0
  let automatic = false
  let needsResult = false

  for (const message of messages) {
    if (message.role === 'user') {
      automatic = (!needsResult || automatic) && isFollowup(message)
      needsResult = true
      if (!automatic) empty = 0
    } else if (hasToolCall(message.parts)) {
      needsResult = false
      empty = 0
    } else if (needsResult && message.turnOrigin !== 'autonomous') {
      needsResult = false
      if (automatic) empty = Math.min(MAX_CONSECUTIVE_EMPTY_FOLLOWUPS, empty + 1)
    }
  }

  return empty
}

export async function followupStopReason(
  conversation: Scope,
  messages: Message[],
  isFollowup: IsFollowup,
) {
  const waiting = Boolean(
    conversation.teamId &&
    (await todoNeedsLogin(conversation.teamId, conversation.sessionId, conversation.userId)),
  )

  return automaticFollowupStop(waiting, emptyFollowups(messages, isFollowup))
}

export async function filterAutomaticFollowups<T extends Input>(
  conversation: Scope,
  messages: Message[],
  pending: T[],
): Promise<T[]> {
  if (!pending.some((input) => alarmId(input) || isAutopilot(input))) return pending
  const isFollowup = await followupInputs(conversation, [...pending, ...messages])

  if (!pending.some(isFollowup)) return pending
  const reason = await followupStopReason(conversation, messages, isFollowup)

  if (!reason) return pending
  logEvent('info', 'mexerica.todo.followup_stopped', { session_id: conversation.sessionId, reason })

  return pending.filter((input) => !isFollowup(input))
}
