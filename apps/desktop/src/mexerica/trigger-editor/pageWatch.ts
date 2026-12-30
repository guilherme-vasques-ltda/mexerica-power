import type { AgentTrigger, AgentTriggerPageWatch } from '../../api/agent-trigger-types.ts'

export const announcesPageWatch = (response: unknown) =>
  (response as { pageWatch?: unknown } | null)?.pageWatch === 1

export function editablePageWatch(trigger?: AgentTrigger) {
  return (
    !trigger ||
    (trigger.triggerType === 'cron' &&
      trigger.timeoutEditable !== false &&
      !trigger.scheduledGate &&
      !trigger.personalReads &&
      (!trigger.precheck || (trigger.precheck.watchPage === true && Boolean(trigger.precheck.url))))
  )
}

export function pageWatchInput(draft: string): AgentTriggerPageWatch | null {
  if (draft.trim().length > 2048) return null
  try {
    const address = new URL(draft.trim())

    if (address.protocol === 'https:' && !address.username && !address.password && !address.port)
      return { kind: 'http', watchPage: true, url: address.href }
  } catch {
    // The form asks for a public HTTPS address.
  }

  return null
}
