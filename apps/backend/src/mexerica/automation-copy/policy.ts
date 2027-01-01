import { config } from '@/config'
import { CRON_TIME_ZONE, isValidCronExpression } from '@/lib/cron'
import { AppError } from '@/lib/errors'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { CreateTriggerInput } from '@/lib/agent/trigger-service/shared'

export function canCopyAutomation(trigger: AgentTrigger, now = new Date()): boolean {
  return (
    config.agent.triggers.allowCopy &&
    trigger.triggerType === 'cron' &&
    Boolean(
      trigger.teamId && trigger.cronExpression && isValidCronExpression(trigger.cronExpression),
    ) &&
    !trigger.scheduledGate &&
    !trigger.precheck &&
    !trigger.personalReads &&
    trigger.packageConnections === undefined &&
    !trigger.executionCredentialAccess &&
    trigger.credentialMode !== 'selected' &&
    !trigger.payloadFilters?.length &&
    !trigger.composio &&
    !trigger.itemJobs &&
    !trigger.requireQuote &&
    (!trigger.expiresAt || trigger.expiresAt > now)
  )
}

export type CopyAutomationInput = Pick<
  CreateTriggerInput,
  'name' | 'messageTemplate' | 'targetSessionId'
> & {
  configRevision: number
  dedupeKey: string
}

/** Copy configuration explicitly. The new trigger has its own approvals and run history. */
export function pausedCopy(
  source: AgentTrigger,
  input: CopyAutomationInput,
  now = new Date(),
): CreateTriggerInput {
  if ((source.configRevision ?? 0) !== input.configRevision) {
    throw new AppError(
      409,
      'automation_copy_stale',
      'Reopen the automation to copy its latest version',
    )
  }
  if (!canCopyAutomation(source, now)) {
    throw new AppError(400, 'automation_copy_unavailable', 'This automation cannot be copied')
  }

  return {
    triggerType: 'cron',
    enabled: false,
    name: input.name,
    messageTemplate: input.messageTemplate,
    targetSessionId: input.targetSessionId,
    cronExpression: source.cronExpression,
    timeZone: source.timeZone ?? CRON_TIME_ZONE,
    ...(source.expiresAt ? { expiresAt: source.expiresAt } : {}),
    ...(source.timeoutSeconds != null ? { timeoutSeconds: source.timeoutSeconds } : {}),
    ...(source.stopPoints?.length ? { stopPoints: source.stopPoints } : {}),
    ...(source.notifyMode === 'news' ? { notifyMode: 'news' } : {}),
    ...(source.reserve ? { reserve: source.reserve } : {}),
  }
}
