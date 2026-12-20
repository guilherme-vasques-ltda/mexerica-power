// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Every hour on the hour from `from` to `to`, every day, in `timeZone`. */
export type CheckInHours = { from: number; to: number; timeZone: string }

const hour = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 23)
    throw new Error('Invalid hour')

  return value
}

/** Whole hours and a plain time zone name only, never anything else the caller sent. */
export function checkInHours(input: Record<string, unknown>): CheckInHours {
  const { timeZone } = input

  if (typeof timeZone !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/u.test(timeZone))
    throw new Error('Invalid time zone')

  return { from: hour(input.from), to: hour(input.to), timeZone }
}
