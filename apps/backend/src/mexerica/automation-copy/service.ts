import { assertTriggerAccess } from '@/lib/agent/trigger-access'
import { createTrigger } from '@/lib/agent/trigger-service/create'
import { findManagedTrigger, parseTriggerId } from '@/lib/agent/trigger-service/shared'
import { AppError } from '@/lib/errors'

import { liveOwnerReadsAlone } from '../scheduled-gate/reads/destination'
import { isAgentCaller } from '../trigger-guard'

import { pausedCopy } from './policy'

import type { TriggerActorContext } from '@/lib/agent/trigger-access'
import type { CopyAutomationInput } from './policy'

export function assertHumanCopy(actor: TriggerActorContext) {
  if (isAgentCaller(actor))
    throw new AppError(403, 'trigger_access_denied', 'Only the owner can copy this automation')
}

export async function copyAutomation(
  id: string,
  input: CopyAutomationInput,
  actor: TriggerActorContext,
) {
  assertHumanCopy(actor)

  const sourceId = parseTriggerId(id)
  const source = await findManagedTrigger(sourceId)

  await assertTriggerAccess(source, actor, 'manage')
  const draft = pausedCopy(source, input)

  if (
    !actor.teamId ||
    !(await liveOwnerReadsAlone(actor.userId, actor.teamId, draft.targetSessionId))
  )
    throw new AppError(400, 'invalid_target_session', 'Choose a conversation only you can read')

  return createTrigger(
    {
      ...draft,
      dedupeKey: `automation-copy:${actor.userId}:${sourceId.toHexString()}:${input.dedupeKey}`,
    },
    { ...actor, source: 'user', sourceContext: { sessionId: draft.targetSessionId } },
  )
}
