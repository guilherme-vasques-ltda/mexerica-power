const localShape = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u

export function localDateTime(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value

  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`
}

/** The nearest offsets around a wall time yield zero, one or two matching instants. */
export function localInstants(value: string, timeZone: string) {
  if (!localShape.test(value)) return []
  const nominal = Date.parse(value + 'Z')

  if (!Number.isFinite(nominal)) return []
  const matches = new Set<number>()

  for (const days of [-1, 0, 1]) {
    const sample = nominal + days * 86_400_000
    const offset = Date.parse(localDateTime(new Date(sample), timeZone) + 'Z') - sample
    const instant = nominal - offset

    if (localDateTime(new Date(instant), timeZone) === value) matches.add(instant)
  }

  return [...matches].sort((a, b) => a - b).map((instant) => new Date(instant).toISOString())
}
