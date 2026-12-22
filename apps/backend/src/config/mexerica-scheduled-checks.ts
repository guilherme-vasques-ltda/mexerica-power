import { bool } from './env'

/**
 * One-time checks (MEP-1554): a person schedules one read-only check, or accepts one a Bot
 * proposed, and gets the result in the conversation with no AI turn. On unless set off. Checks by
 * command or by reads also need their own scheduled gate switches.
 */
export function mexericaScheduledChecksEnabled(): boolean {
  return bool('MEXERICA_SCHEDULED_CHECKS', true)
}
