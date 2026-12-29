import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { AppError } from '@/lib/errors'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { StageDef, WorkflowDefinition } from '../policy'

export function signedSource(trigger: AgentTrigger) {
  return (
    trigger.triggerType === 'webhook' &&
    (trigger.webhookAuthMode === 'hmac' || trigger.webhookAuthMode === 'standard-webhooks')
  )
}

export async function liveConfirmationSource(
  triggerId: string,
  teamId: string,
  userId: string,
  now: Date,
) {
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(triggerId),
    teamId,
    userId,
    triggerType: 'webhook',
    enabled: true,
  })

  return trigger && signedSource(trigger) && (!trigger.expiresAt || trigger.expiresAt > now)
    ? trigger
    : null
}

export async function checkConfirmationSources(
  stages: StageDef[],
  teamId: string,
  userId: string,
  now: Date,
) {
  for (const stage of stages) {
    if (stage.kind !== 'confirmation_wait') continue
    if (!(await liveConfirmationSource(stage.triggerId, teamId, userId, now))) {
      throw new AppError(
        400,
        'invalid_confirmation_source',
        'Choose an enabled signed webhook you own',
      )
    }
  }
}

export function workflowHasConfirmation(definition: Pick<WorkflowDefinition, 'stages'>) {
  return definition.stages.some((stage) => stage.kind === 'confirmation_wait')
}
