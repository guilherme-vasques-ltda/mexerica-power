/** Whether a snooze time is in the future and at most one year ahead, as the server requires. */
export function snoozeUntilProblem(until: Date, now = new Date()): 'past' | 'too-far' | null {
  if (Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return 'past'
  const max = new Date(now)

  max.setFullYear(max.getFullYear() + 1)
  if (until.getTime() > max.getTime()) return 'too-far'

  return null
}

/** A Date as the value a `datetime-local` field takes, in local time. */
export function datetimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')

  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}
