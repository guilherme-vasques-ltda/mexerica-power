// What the owner decides about a held message (MEP-1558): run it as it is, edited or with a reply,
// once; or mark it as read, which never runs it.
import { ObjectId } from 'mongodb'

import { PENDING_TEXT_CHARS } from '@/lib/agent/pending-messages'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireHeldMessage } from '@/lib/agent/trigger-executor'
import { TRIGGER_PAUSED } from '@/lib/agent/trigger-executor-authorization'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { editedSpans, shiftSpans } from './edited-spans'
import {
  claimHeldMessage,
  findHeldMessage,
  markHeldRead,
  returnToHeld,
  settleReleased,
} from './store'

import type { OutsideSpan } from '../outside-content'
import type { HeldMessage, HeldOwner } from './store'

export type HeldDecision =
  | { action: 'run' }
  | { action: 'edit'; text: string }
  | { action: 'reply'; text: string }
  | { action: 'read' }

const replyLead = (reply: string) =>
  `The conversation's owner reviewed the held message below and replied:\n${reply}\n\nHeld message:\n`

const cutSpans = (spans: readonly OutsideSpan[]) =>
  spans.flatMap(([start, end]) =>
    start < PENDING_TEXT_CHARS ? [[start, Math.min(end, PENDING_TEXT_CHARS)] as OutsideSpan] : [],
  )

/** What the Bot gets: the event's words stay marked as outside text whatever the owner did. */
export function decidedMessage(
  { text = '', spans = [] }: Pick<HeldMessage, 'text' | 'spans'>,
  decision: Exclude<HeldDecision, { action: 'read' }>,
): { text: string; outside: OutsideSpan[] } {
  if (decision.action === 'edit') {
    // The person edited what the app showed, which is as much as a conversation takes.
    const shown = text.slice(0, PENDING_TEXT_CHARS)

    return { text: decision.text, outside: editedSpans(shown, decision.text, cutSpans(spans)) }
  }
  if (decision.action === 'reply') {
    const lead = replyLead(decision.text)

    return { text: lead + text, outside: shiftSpans(spans, lead.length) }
  }

  return { text, outside: spans }
}

const automationOff = () =>
  new AppError(
    412,
    'held_message_automation_off',
    'The automation of this message is off or was removed. Turn it on to run the message.',
  )

async function decided(owner: HeldOwner, _id: ObjectId): Promise<never> {
  if (!(await findHeldMessage(owner, _id)))
    throw new AppError(404, 'not_found', 'Held message not found')
  throw new AppError(409, 'held_message_decided', 'This message was already decided')
}

/** Hands the message to its conversation. Its fire id is the record's, so no retry runs it twice. */
async function fire(row: HeldMessage, message: { text: string; outside: OutsideSpan[] }) {
  const trigger = await agentTriggers().findOne({ _id: new ObjectId(row.triggerId) })

  // A fire of a Trigger that is off is dropped by the queue: it stays held instead.
  if (!trigger?.enabled || trigger.userId !== row.userId || trigger.teamId !== row.teamId)
    throw automationOff()
  const { run } = await fireHeldMessage(trigger, message, `held:${row._id.toHexString()}`).catch(
    (error: unknown) => {
      if (error instanceof AppError && TRIGGER_PAUSED.has(error.code)) throw automationOff()
      throw error
    },
  )

  void run.catch((error: unknown) => {
    logError('webhook.trigger_execution_failed', error, { trigger_id: row.triggerId })
  })
}

export async function decideHeldMessage(
  owner: HeldOwner,
  _id: ObjectId,
  decision: HeldDecision,
  now = new Date(),
): Promise<'released' | 'read'> {
  if (decision.action === 'read') {
    if (!(await markHeldRead(owner, _id, now))) await decided(owner, _id)
    logEvent('info', 'held_message.read', { held_id: String(_id) })

    return 'read'
  }
  const row = await claimHeldMessage(owner, _id, now)

  if (!row) return decided(owner, _id)
  try {
    await fire(row, decidedMessage(row, decision))
  } catch (error) {
    await returnToHeld(row)
    throw error
  }
  // It is with the Bot already: a failed write here leaves a claim that expires, never a second run.
  await settleReleased(row, now).catch((error: unknown) => {
    logError('held_message.settle_failed', error, { held_id: String(_id) })
  })
  logEvent('info', 'held_message.released', { held_id: String(_id), action: decision.action })

  return 'released'
}
