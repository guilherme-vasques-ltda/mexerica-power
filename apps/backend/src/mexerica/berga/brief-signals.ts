// What reaches the BERGA brief from real product events, after the source's own checks passed:
// a Composio Trigger event already matched to its owner's account, Personal Credential and
// payload filters, or a GitHub wake already authorized for its conversation. Only the event's
// ids are kept, only for a source the person opted into, and nothing is sent anywhere.
import { logEvent } from '@/lib/observability'

import { noteMeeting } from './brief-meeting-intake'
import { DAY, localDay, mailCategory } from './brief-policy'
import { briefSignals, consent, readPreferences, upsertSignal } from './brief-store'

import type { ComposioPayload } from './brief-meeting-intake'
import type { BriefScope } from './brief-store'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { AgentTrigger, ComposioTriggerBinding } from '@/lib/agent/trigger-db'

const MAIL_IDS_KEPT = 200

async function noteMail(
  scope: BriefScope,
  trigger: AgentTrigger,
  binding: ComposioTriggerBinding,
  payload: ComposioPayload,
  now: Date,
) {
  const messageId = payload.message_id

  // A message without an id cannot be told from a redelivery, so it is not counted.
  if (!messageId) return
  const { preferences } = await readPreferences(scope)
  // One card per Trigger, config revision and local day: a category belongs to the query
  // that guaranteed it, so an edited Trigger starts a new card.
  const configRevision = trigger.configRevision ?? 0
  const key = `mail:${String(trigger._id)}:r${String(configRevision)}:${localDay(now, preferences.timeZone)}`
  const allowed = await consent(scope, 'email', key, now)

  if (!allowed) return
  const category = mailCategory(binding.config.query)

  await upsertSignal(
    scope,
    key,
    { messageIds: { $ne: messageId } },
    {
      $push: { messageIds: { $each: [messageId], $slice: -MAIL_IDS_KEPT } },
      $inc: { count: 1 },
      $set: {
        kind: 'mail',
        consentRevision: allowed.revision,
        triggerId: String(trigger._id),
        connectedAccountId: binding.connectedAccountId,
        credentialId: binding.credentialId,
        configRevision,
        ...(trigger.targetSessionId ? { sessionId: trigger.targetSessionId } : {}),
        receivedAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + 1.5 * DAY),
      },
      ...(category ? {} : { $unset: { category: '' } }),
      $setOnInsert: { ...scope, key, source: 'email', ...(category ? { category } : {}) },
    },
  )
}

/**
 * Called by the Composio webhook once an event passed every check of its Trigger, before it is
 * delivered. Never throws: the brief must not cost the Trigger its delivery.
 */
export async function noteBergaComposioEvent(
  trigger: AgentTrigger,
  payload: ComposioPayload,
  now = new Date(),
): Promise<void> {
  try {
    const binding = trigger.composio

    if (!trigger.teamId || !binding || !trigger._id) return
    const scope = { teamId: trigger.teamId, userId: trigger.userId }

    await (payload.event === 'gmail.new_message'
      ? noteMail(scope, trigger, binding, payload, now)
      : noteMeeting(scope, trigger, binding, payload, now))
  } catch (error) {
    logEvent('warn', 'berga.brief.composio_note_failed', {
      trigger_id: String(trigger._id),
      error: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/**
 * Called by an authorized GitHub wake of a conversation. One card per pull request for its
 * owner, however many events of the same build arrive; the card is read again from the
 * conversation's linked resource when shown. Never throws.
 */
export async function noteBergaResourceEvent(
  conversation: Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>,
  resource: Pick<SessionResource, 'key' | 'provider' | 'health'>,
  now = new Date(),
): Promise<void> {
  try {
    if (resource.provider !== 'github' || !conversation.teamId) return
    const scope = { teamId: conversation.teamId, userId: conversation.userId }
    const key = `git:${resource.key}`
    const allowed = await consent(scope, 'git', key, now)

    if (!allowed) return
    const existing = await briefSignals().findOne({ ...scope, key })
    const blocked = Boolean(resource.health)
    // A new block after a recovery is a new round, so a card set aside earlier shows again.
    const newRound = blocked && !existing?.lastBlocked

    await upsertSignal(
      scope,
      key,
      {},
      {
        $set: {
          kind: 'git',
          consentRevision: allowed.revision,
          sessionId: conversation.sessionId,
          resourceKey: resource.key,
          lastBlocked: blocked,
          ...(blocked ? { blocked: true } : {}),
          receivedAt: now,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + 7 * DAY),
        },
        ...(newRound ? { $inc: { round: 1 } } : {}),
        $setOnInsert: { ...scope, key, source: 'git' },
      },
    )
  } catch (error) {
    logEvent('warn', 'berga.brief.resource_note_failed', {
      session_id: conversation.sessionId,
      error: error instanceof Error ? error.name : 'unknown',
    })
  }
}
