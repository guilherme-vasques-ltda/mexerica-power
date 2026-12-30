import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import { agendaDestination, agendaDestinationOf, agendaUnavailable } from './destination'

import type { TriggerActor } from '@/lib/agent/trigger-access'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { UpdateTriggerPatch } from '@/lib/agent/trigger-service/shared'

export const AGENDA_DEDUPE_PREFIX = 'routine-agenda:'
export const LEGACY_AGENDA_KEY = /^agenda-preview:[a-f0-9]{64}$/u
export const DEFAULT_WEEKLY_AGENDA = '0 9 * * 1'

function needsReview() {
  return new AppError(409, 'agenda_review_required', 'Review the weekly agenda in its conversation')
}

export function assertAgendaCanRun(trigger: AgentTrigger) {
  if (
    trigger.routineAgenda &&
    (trigger.routineAgenda !== 'accepted' || !config.mexericaGateReads.reviewedAgenda)
  )
    throw needsReview()
}

export async function reviewAgendaUpdate(
  trigger: AgentTrigger,
  actor: TriggerActor,
  patch: UpdateTriggerPatch,
) {
  const { routineAgendaDecision, configRevision, enabled, ...changes } = patch
  const state = trigger.routineAgenda

  if (!state) {
    if (routineAgendaDecision !== undefined) throw agendaUnavailable()

    return
  }
  if (state === 'declined') throw agendaUnavailable()
  if (isAgentCaller(actor)) throw needsReview()

  if (configRevision !== undefined && configRevision !== trigger.configRevision)
    throw new AppError(409, 'trigger_changed', 'The weekly agenda changed; review it again')

  const fields = Object.keys(changes)
  const isDeciding = routineAgendaDecision !== undefined

  if (
    (state === 'review' && enabled === true) !== (routineAgendaDecision === 'accept') ||
    (routineAgendaDecision === 'decline' && (state !== 'review' || enabled !== undefined)) ||
    (isDeciding && fields.length > 0)
  )
    throw needsReview()
  // The work and destination are fixed. Only a weekly time and its zone are editable.
  if (
    fields.some((key) => key !== 'cronExpression' && key !== 'timeZone') ||
    (changes.cronExpression !== undefined &&
      !/^\d{1,2} \d{1,2} \* \* [0-6]$/u.test(changes.cronExpression.trim()))
  )
    throw new AppError(400, 'agenda_weekly_only', 'Choose one weekly time for this agenda')
  if ((isDeciding || fields.length > 0) && configRevision === undefined) throw needsReview()
  if (isDeciding || enabled || fields.length > 0) {
    const destination = agendaDestinationOf(trigger)

    if (!destination || !(await agendaDestination(destination, trigger))) throw agendaUnavailable()
  }
  if (routineAgendaDecision === 'accept') return 'accepted' as const
  if (routineAgendaDecision === 'decline') return 'declined' as const
  if (
    state === 'accepted' &&
    ((changes.cronExpression !== undefined &&
      changes.cronExpression.trim() !== trigger.cronExpression) ||
      (changes.timeZone !== undefined && changes.timeZone !== trigger.timeZone))
  )
    return 'review' as const
}
