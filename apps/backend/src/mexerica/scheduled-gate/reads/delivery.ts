// Mexerica (MEP-1574, slice 7): a delivery a reads gate let through never waits in the shared
// queue and never goes to an outside channel. It is checked against what is stored now, under the
// consent the gate passed with, before anything is done for it, and a busy conversation drops it.
import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'

import { liveDestinationPrivate, privatePeopleDestination } from './destination'
import { loadLiveSource } from './source'
import { standingOf } from './standing'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { ReadsDeps } from './runner'

const liveDeps: Pick<ReadsDeps, 'loadSource' | 'isMember' | 'destinationPrivate'> = {
  loadSource: loadLiveSource,
  isMember: async (userId, teamId) => Boolean(await getTeamMembership(userId, teamId)),
  destinationPrivate: (live) =>
    (live.gate.steps.some((s) => s.op === 'people_date')
      ? privatePeopleDestination
      : liveDestinationPrivate)(live.userId, live.teamId, live.targetSessionId),
}

export async function readsDeliveryStands(
  triggerId: string,
  sessionId: string,
  consent: string,
  deps: Pick<ReadsDeps, 'loadSource' | 'isMember' | 'destinationPrivate'> = liveDeps,
  enabled: boolean = config.mexericaGateReads.enabled,
  ownerUserId?: string,
): Promise<boolean> {
  if (!enabled) return false
  const standing = await standingOf(deps, triggerId, {
    consent,
    ...(ownerUserId ? { ownerUserId } : {}),
  })

  return 'live' in standing && standing.live.targetSessionId === sessionId
}

type Stands = (
  triggerId: string,
  sessionId: string,
  consent: string,
  ownerUserId?: string,
) => Promise<boolean>

export const liveReadsStands: Stands = (triggerId, sessionId, consent, ownerUserId) =>
  readsDeliveryStands(
    triggerId,
    sessionId,
    consent,
    liveDeps,
    config.mexericaGateReads.enabled,
    ownerUserId,
  )

type Target = { sessionId: string; kind?: string; external?: string; botTopicOf?: string }

/**
 * The delivery is exactly the Trigger's own fire for its own app Task: it carries no channel, answer,
 * relay or other conversation's routing, and the conversation it lands in is no chat, outside chat or
 * Bot topic. Anything else is not this slice's to deliver.
 */
export function internalFire(
  message: PendingUserMessage,
  triggerId: string,
  target: Target,
  sessionId: string,
): boolean {
  const sender = message.metadata?.sender

  return (
    message.source === 'agent.resource' &&
    message.scheduledTriggerId === triggerId &&
    sender?.type === 'system' &&
    sender.id === `${TRIGGER_SENDER_PREFIX}${triggerId}` &&
    !message.speaksIn &&
    !message.answers &&
    !message.metadata?.botTopicRelay &&
    !message.metadata?.sourceSessionId &&
    !message.metadata?.channelPost &&
    target.sessionId === sessionId &&
    !target.kind &&
    !target.external &&
    !target.botTopicOf
  )
}

/** Whether the fire may still do its next thing: internal, and the check it passed under stands now. */
export async function readsFireStands(
  message: PendingUserMessage,
  triggerId: string | undefined,
  target: Target,
  sessionId: string,
  stands: Stands = liveReadsStands,
): Promise<boolean> {
  return Boolean(
    triggerId &&
    message.gateConsent &&
    internalFire(message, triggerId, target, sessionId) &&
    (await stands(triggerId, sessionId, message.gateConsent, message.actorUserId)),
  )
}

/** Only a valid fire can lose its turn to a busy destination. Neither drop is queued. */
export async function claimReadsDelivery(
  message: PendingUserMessage,
  triggerId: string | undefined,
  target: Target,
  sessionId: string,
  claim: () => Promise<(() => void) | null>,
  stands?: Stands,
): Promise<{ release: () => void } | { reason: 'check_not_standing' | 'target_busy' }> {
  if (!(await readsFireStands(message, triggerId, target, sessionId, stands)))
    return { reason: 'check_not_standing' }
  const release = await claim()

  if (release) return { release }

  return (await readsFireStands(message, triggerId, target, sessionId, stands))
    ? { reason: 'target_busy' }
    : { reason: 'check_not_standing' }
}
