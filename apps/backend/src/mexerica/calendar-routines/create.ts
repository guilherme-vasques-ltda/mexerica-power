import { config } from '@/config'
import { createTrigger } from '@/lib/agent/trigger-service/create'
import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'

import { liveOwnerReadsAlone } from '../scheduled-gate/reads/destination'
import { isAgentCaller } from '../trigger-guard'

import type { TriggerActorContext } from '@/lib/agent/trigger-access'

const defaults = { createTrigger, liveOwnerReadsAlone }

export async function createReadyRoutine(
  body: Record<string, unknown>,
  actor: TriggerActorContext,
  deps = defaults,
) {
  if (isAgentCaller(actor))
    throw new AppError(403, 'trigger_access_denied', 'Only a person can create a ready routine')
  if (!config.agent.triggers.allowReadyRoutines)
    throw new AppError(404, 'not_found', 'Ready routines are unavailable')

  const {
    calendarRoutine,
    name,
    messageTemplate,
    targetSessionId,
    cronExpression,
    timeZone,
    dedupeKey,
  } = body

  if (
    (calendarRoutine !== 'vencimentos-do-dia' && calendarRoutine !== 'resumo-da-semana') ||
    typeof name !== 'string' ||
    typeof messageTemplate !== 'string' ||
    typeof targetSessionId !== 'string' ||
    typeof cronExpression !== 'string' ||
    typeof timeZone !== 'string' ||
    !isValidTimeZone(timeZone) ||
    typeof dedupeKey !== 'string' ||
    !/^calendar:[\da-f-]{36}$/i.test(dedupeKey)
  )
    throw new AppError(400, 'invalid_request', 'Choose and review a ready routine first')

  if (
    !actor.teamId ||
    !(await deps.liveOwnerReadsAlone(actor.userId, actor.teamId, targetSessionId))
  )
    throw new AppError(400, 'invalid_target_session', 'Choose a conversation only you can read')

  return deps.createTrigger(
    {
      name,
      messageTemplate,
      targetSessionId,
      cronExpression,
      timeZone,
      triggerType: 'cron',
      enabled: false,
      dedupeKey: `calendar-routine:${actor.userId}:${calendarRoutine}:${dedupeKey}`,
    },
    { ...actor, source: 'user', sourceContext: { sessionId: targetSessionId } },
  )
}
