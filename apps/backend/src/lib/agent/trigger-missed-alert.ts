// The owner's alert for a missed or cut-off Trigger run. Callers alert once per outage.
import { logEvent } from '@/lib/observability'

import type { AgentTrigger, TriggerRunAnomalyReason } from './trigger-db-types'
import type { notifyNudge } from '@/lib/push/notify-entry'

function describeDueTime(expected: Date, timeZone = 'UTC'): string {
  // sv-SE renders year-month-day then 24-hour time, a stable shape for any reader.
  const formatted = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(expected)

  return `${formatted} (${timeZone})`
}

/** Tells the owner a run was missed. Callers alert once per outage. */
export function alertMissedRun(
  trigger: AgentTrigger,
  expected: Date,
  notify: typeof notifyNudge,
  cause: TriggerRunAnomalyReason = 'did-not-run',
): void {
  logEvent('warn', 'agent.trigger.missed_run', {
    trigger_id: trigger._id?.toString(),
    team_id: trigger.teamId,
    expected_at: expected.toISOString(),
  })
  if (trigger.targetSessionId && trigger.teamId) {
    const due = describeDueTime(expected, trigger.timeZone)
    const cutOff = cause === 'cut-off-after-tools'

    notify([trigger.userId], {
      kind: 'routine',
      sessionId: trigger.targetSessionId,
      teamId: trigger.teamId,
      title: cutOff ? 'Trigger run cut off' : 'Trigger missed a run',
      // A cut-off fire ran its tools, so running it again may repeat what they did.
      body: cutOff
        ? `${trigger.name} started at ${due} and a restart cut it off after it ran tools. Check what it did before running it again.`
        : `${trigger.name} was due at ${due} and did not run.`,
    })
  }
}
