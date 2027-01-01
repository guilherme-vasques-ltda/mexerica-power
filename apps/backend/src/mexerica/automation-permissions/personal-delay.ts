// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const PERSONAL_DELAY_MINUTES = [5, 15, 30, 60, 360] as const
export type PersonalDelayMinutes = (typeof PERSONAL_DELAY_MINUTES)[number]

export function privateDelayExpired(
  minutes: PersonalDelayMinutes | undefined,
  slot: Date,
  start: Date,
) {
  return minutes !== undefined && start.getTime() - slot.getTime() > minutes * 60_000
}
