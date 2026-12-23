import { z } from 'zod'

import { AppError } from '@/lib/errors'

export const civilDay = z

  .string()
  .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)

    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  })
export const clockTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
export const timeZone = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/u)
export const due = z.union([
  z.null(),
  z.object({ date: civilDay }).strict(),
  z
    .object({
      date: civilDay,
      time: clockTime,
      zone: timeZone,
      offset: z
        .string()
        .regex(/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/u)
        .optional(),
    })
    .strict(),
])

export type Due =
  | null
  | { date: string }
  | { date: string; time: string; zone: string; offset: string; instant: string }

function clockError(details?: { offsets: string[] }): never {
  throw new AppError(
    400,
    'personal_tasks_clock',
    'Choose a valid local time and time zone.',
    details,
  )
}

function wallCandidates(date: string, time: string, zone: string) {
  let formatter: Intl.DateTimeFormat

  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      timeZoneName: 'longOffset',
    })
  } catch {
    return clockError()
  }

  const wall = Date.parse(`${date}T${time}:00Z`)
  const hour = 3_600_000
  const offsets = new Set<string>()
  const offsetAt = (at: number) => {
    const label = formatter.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value

    return label === 'GMT' ? '+00:00' : (label?.replace(/^GMT/u, '') ?? '+00:00')
  }

  for (const hours of [-48, -24, 0, 24, 48]) offsets.add(offsetAt(wall + hours * hour))

  const candidates = [...offsets]
    .flatMap((offset) => {
      const at = Date.parse(`${date}T${time}:00${offset}`)

      return Number.isFinite(at) && offsetAt(at) === offset ? [{ offset, at }] : []
    })
    .sort((a, b) => a.at - b.at)

  return { candidates, before: offsetAt(wall - 24 * hour) }
}

export function resolveDue(value: z.infer<typeof due>): Due {
  if (!value || !('time' in value)) return value
  const { date, time, zone } = value
  const { candidates } = wallCandidates(date, time, zone)
  const single = candidates.length === 1 ? candidates[0] : undefined
  const selected = value.offset
    ? candidates.find((option) => option.offset === value.offset)
    : single

  if (!selected) return clockError({ offsets: candidates.map((option) => option.offset) })

  return { date, time, zone, offset: selected.offset, instant: new Date(selected.at).toISOString() }
}

/** The next occurrence keeps the series' wall time; a repeated hour takes its first instant and a skipped hour moves forward by the gap. */
export function advanceDue(current: NonNullable<Due>, date: string): NonNullable<Due> {
  if (!('time' in current)) return { date }
  const { time, zone } = current
  const { candidates, before } = wallCandidates(date, time, zone)
  const first = candidates[0]

  if (first)
    return { date, time, zone, offset: first.offset, instant: new Date(first.at).toISOString() }
  const at = Date.parse(`${date}T${time}:00${before}`)

  return { date, time, zone, offset: before, instant: new Date(at).toISOString() }
}
