// Cron schedules are stored and evaluated in UTC. These helpers put a UTC
// instant next to the viewer's wall clock; every function takes the zone
// explicitly so callers (and tests) decide whose clock "your time" means.

export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

type ZonedParts = { ymd: string; hm: string }

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  let formatter = partsFormatters.get(timeZone)

  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    partsFormatters.set(timeZone, formatter)
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    formatter.formatToParts(instant).find((p) => p.type === type)?.value ?? ''

  return {
    ymd: `${part('year')}-${part('month')}-${part('day')}`,
    hm: `${part('hour')}:${part('minute')}`,
  }
}

/** "UTC+8", "UTC+5:30", "UTC-7", or "UTC" for a zero offset. */
export function utcOffsetLabel(instant: Date, timeZone: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(instant)
    .find((p) => p.type === 'timeZoneName')?.value

  // ICU builds disagree on zero: some print "GMT", others "GMT+0".
  return (name ?? 'GMT').replace(/^GMT/, 'UTC').replace(/^UTC[+-]0(?::00)?$/, 'UTC')
}

/** The place a zone id names, the way a person says it: "America/New_York" → "New York". */
function zonePlace(timeZone: string): string {
  return (timeZone.split('/').pop() ?? timeZone).replace(/_/g, ' ')
}

/** "Taipei, UTC+8" — the zone a list of times is read in, named once above it. */
export function zoneLabel(timeZone: string, instant: Date): string {
  const offset = utcOffsetLabel(instant, timeZone)

  return timeZone === 'UTC' ? offset : `${zonePlace(timeZone)}, ${offset}`
}

/**
 * Where a UTC time of day lands on the viewer's clock, on the date of `ref`.
 * `dayShift` is -1 / 0 / +1 when the local date is before / on / after the
 * UTC date — what turns "Mon 01:00 UTC" into "Sun 18:00" in Los Angeles.
 */
export function utcTimeOfDayInZone(
  hour: number,
  minute: number,
  timeZone: string,
  ref: Date,
): { hm: string; dayShift: -1 | 0 | 1 } {
  const instant = new Date(
    Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), hour, minute),
  )
  const utc = zonedParts(instant, 'UTC')
  const local = zonedParts(instant, timeZone)

  if (local.ymd === utc.ymd) return { hm: local.hm, dayShift: 0 }

  return { hm: local.hm, dayShift: local.ymd < utc.ymd ? -1 : 1 }
}
