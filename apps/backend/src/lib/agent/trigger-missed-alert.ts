// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The owner's alert for a missed or cut-off Trigger run. Callers alert once per outage.
import { accountLanguage, pushTemplate } from '@/mexerica/push-copy'
import { logEvent } from '@/lib/observability'

import type { AgentTrigger, TriggerRunAnomalyReason } from './trigger-db-types'
import type { TriggerRunDeps } from './trigger-missed-runs'

function describeDueTime(expected: Date, timeZone = 'UTC'): string {
  // sv-SE renders year-month-day then 24-hour time, a stable shape for any reader.
  const formatted = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(expected)

  return `${formatted} (${timeZone})`
}

export async function alertMissedRun(
  trigger: AgentTrigger,
  expected: Date,
  { notify, language = accountLanguage }: Pick<TriggerRunDeps, 'notify' | 'language'>,
  cause: TriggerRunAnomalyReason = 'did-not-run',
  missingTool = false,
): Promise<void> {
  logEvent('warn', 'agent.trigger.missed_run', {
    trigger_id: trigger._id?.toString(),
    team_id: trigger.teamId,
    expected_at: expected.toISOString(),
  })
  if (trigger.targetSessionId && trigger.teamId) {
    const due = describeDueTime(expected, trigger.timeZone)
    const missingToolLanguage =
      missingTool && cause === 'did-not-run' ? await language(trigger.userId) : undefined
    const cutOff = cause === 'cut-off-after-tools'

    notify([trigger.userId], {
      kind: 'routine',
      sessionId: trigger.targetSessionId,
      teamId: trigger.teamId,
      title: missingToolLanguage
        ? pushTemplate(missingToolLanguage, 'missingToolTitle')
        : cutOff
          ? 'Trigger run cut off'
          : 'Trigger missed a run',
      // A cut-off fire ran its tools, so running it again may repeat what they did.
      body: missingToolLanguage
        ? `${trigger.name} · ${due}\n${pushTemplate(missingToolLanguage, 'missingToolBody')}`
        : cutOff
          ? `${trigger.name} started at ${due} and a restart cut it off after it ran tools. Check what it did before running it again.`
          : `${trigger.name} was due at ${due} and did not run.`,
    })
  }
}
