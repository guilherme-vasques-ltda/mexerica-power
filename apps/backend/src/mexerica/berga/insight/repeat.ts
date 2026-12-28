// The same matter is told once in 30 days (MEP-1760), whether the person dismissed it or not.
// Pure: the caller keeps the record and says what time it is.
import { plain } from '../../outside-signals/detect'

import { calendarRefs } from './proofs'

import type { Finding } from './finding'

export const REPEAT_WINDOW_MS = 30 * 86_400_000

/** All that is remembered of a finding: no sender, subject line or text of an item. */
export type Told = {
  subjectKey: string
  eventIds: string[]
  at: Date
  outcome: 'shown' | 'dismissed'
}

export function subjectKey(subject: string): string {
  return plain(subject)
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function toldFrom(finding: Finding, at: Date, outcome: Told['outcome'] = 'shown'): Told {
  return { subjectKey: subjectKey(finding.subject), eventIds: calendarRefs(finding), at, outcome }
}

const sameOrder = (ids: readonly string[]) => ids.toSorted((a, b) => a.localeCompare(b)).join('\n')

/** New words over the same calendar events are still the same matter. */
export function isRepeat(finding: Finding, told: readonly Told[], now: Date): boolean {
  const { subjectKey: key, eventIds } = toldFrom(finding, now)
  const events = sameOrder(eventIds)

  return told.some(
    (past) =>
      now.getTime() - past.at.getTime() < REPEAT_WINDOW_MS &&
      (past.subjectKey === key || sameOrder(past.eventIds) === events),
  )
}
