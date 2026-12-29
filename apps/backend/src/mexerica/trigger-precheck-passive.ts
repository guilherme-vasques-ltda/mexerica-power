// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logEvent } from '@/lib/observability'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Collection, Filter } from 'mongodb'

export async function recordPassivePrecheckOutcome(
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>,
  trigger: AgentTrigger,
  triggerId: string,
  outcome: { status: 'unchanged'; hash: string } | { status: 'error'; error: string },
  now: Date,
  precheckRevisionFilter: Filter<AgentTrigger>,
): Promise<void> {
  const filter = {
    _id: trigger._id,
    enabled: true,
    $and: [
      precheckRevisionFilter,
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
    ],
  }

  if (outcome.status === 'unchanged') {
    await triggers.updateOne(filter, {
      $set: {
        lastFiredAt: now,
        'precheckState.lastCheckedAt': now,
        'precheckState.lastStatus': 'unchanged',
      },
      $unset: { 'precheckState.lastError': '' },
    })

    return
  }

  await triggers.updateOne(filter, {
    $set: {
      lastFiredAt: now,
      'precheckState.lastCheckedAt': now,
      'precheckState.lastStatus': 'error',
      'precheckState.lastError': outcome.error,
    },
  })
  logEvent('warn', 'agent.trigger.precheck_error', {
    trigger_id: triggerId,
    team_id: trigger.teamId,
  })
}
