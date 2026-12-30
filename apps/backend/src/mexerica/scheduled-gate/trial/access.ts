import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'
import { liveDestinationPrivate } from '../reads/destination'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

export function trialEligible(trigger: AgentTrigger, now: Date): boolean {
  return (
    config.mexericaGateReads.enabled &&
    trigger.triggerType === 'cron' &&
    trigger.enabled &&
    trigger.notifyMode === 'news' &&
    !trigger.scheduledGate &&
    !trigger.precheck &&
    !trigger.itemJobs &&
    !trigger.personalReads &&
    (!trigger.expiresAt || trigger.expiresAt > now)
  )
}

export async function mayReadTrialTask(trigger: AgentTrigger): Promise<boolean> {
  return Boolean(
    trigger.teamId &&
    (await getTeamMembership(trigger.userId, trigger.teamId)) &&
    (await liveDestinationPrivate(trigger.userId, trigger.teamId, trigger.targetSessionId)),
  )
}
