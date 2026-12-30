import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { createTrigger, updateTrigger } from '@/lib/agent/trigger-service'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'
import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'

import { agendaDestination, agendaDestinationFilter } from './destination'
import { AGENDA_DEDUPE_PREFIX, DEFAULT_WEEKLY_AGENDA, LEGACY_AGENDA_KEY } from './review'

import type { AgendaDestination } from './destination'
import type { TriggerActorContext } from '@/lib/agent/trigger-access'

export async function readAgendaOffer(destination: AgendaDestination, actor: TriggerActorContext) {
  const { targetSessionId, botId } = destination
  const linked = await agendaDestination(destination, actor)

  if (!linked) return { state: 'unavailable' as const }
  const offer = linked.conversation.routineAgendaOffer

  if (offer === 'declined') return { state: 'closed' as const }
  const scope = { userId: actor.userId, teamId: actor.teamId, targetSessionId }

  if (!offer) {
    // A weekly agenda saved in the earlier Desktop flow already serves this conversation.
    const previous = await agentTriggers().findOne(
      {
        ...scope,
        targetSessionId: { $in: [targetSessionId, botId] },
        dedupeKey: LEGACY_AGENDA_KEY,
      },
      { projection: { _id: 1 } },
    )

    return { state: previous ? ('closed' as const) : ('available' as const) }
  }
  const trigger = await agentTriggers().findOne({ ...scope, _id: offer, routineAgendaBotId: botId })

  if (trigger?.routineAgenda === 'declined') return { state: 'closed' as const }
  if (!trigger?.routineAgenda) return { state: 'unavailable' as const }

  return { state: 'created' as const, trigger: { ...serializeTrigger(trigger), canManage: true } }
}

export async function chooseAgendaOffer(
  destination: AgendaDestination,
  actor: TriggerActorContext,
  choice:
    | { action: 'decline' }
    | { action: 'draft'; name: string; timeZone: string; legacyInstructions: string },
) {
  const { targetSessionId, botId } = destination
  let offer = await readAgendaOffer(destination, actor)

  if (choice.action === 'decline') {
    if (offer.state === 'available') {
      await agentConversations().updateOne(
        {
          ...agendaDestinationFilter(destination, actor),
          routineAgendaOffer: { $exists: false },
        },
        { $set: { routineAgendaOffer: 'declined' } },
      )
      offer = await readAgendaOffer(destination, actor)
    }
    if (offer.state === 'created' && offer.trigger.routineAgenda === 'review' && offer.trigger.id) {
      await updateTrigger(offer.trigger.id, actor, {
        configRevision: offer.trigger.configRevision,
        routineAgendaDecision: 'decline',
      })

      return { state: 'closed' as const }
    }

    return offer
  }
  if (offer.state !== 'available') return offer
  if (!isValidTimeZone(choice.timeZone))
    throw new AppError(400, 'invalid_request', 'Choose a time zone for the weekly agenda')
  // The earlier calendar editor matched the localized instructions of manually saved agendas.
  const previous = await agentTriggers().findOne(
    {
      userId: actor.userId,
      teamId: actor.teamId,
      targetSessionId: { $in: [targetSessionId, botId] },
      triggerType: 'cron',
      cronExpression: DEFAULT_WEEKLY_AGENDA,
      timeZone: choice.timeZone,
      messageTemplate: choice.legacyInstructions,
      expiresAt: { $exists: false },
    },
    { projection: { _id: 1 } },
  )

  if (previous) {
    return { state: 'existing' as const, triggerId: previous._id.toHexString() }
  }
  try {
    await createTrigger(
      {
        name: choice.name,
        targetSessionId,
        triggerType: 'cron',
        cronExpression: DEFAULT_WEEKLY_AGENDA,
        timeZone: choice.timeZone,
        messageTemplate:
          'Summarize my automation agenda for the next seven days in this conversation. Read the schedule only.',
        dedupeKey: AGENDA_DEDUPE_PREFIX + targetSessionId,
        enabled: false,
      },
      { ...actor, source: 'user' },
      botId,
    )
  } catch (error) {
    // A dismissal or another window's draft can win while this request is in progress.
    const current = await readAgendaOffer(destination, actor)

    if (current.state !== 'available') return current
    throw error
  }

  return readAgendaOffer(destination, actor)
}
