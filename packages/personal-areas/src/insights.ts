import { MEETINGS_CATEGORY, parseMeetingDurationMinutes } from './meeting-note.ts'

import type { NoteSummary } from './notes.ts'

export type InsightsRange = '7d' | '30d' | 'all'

export const MIN_MEETINGS_FOR_WEEKDAY = 5

export type InsightsBadgeId =
  'first_meeting' | 'five_meetings' | 'ten_notes' | 'three_categories' | 'active_week'

export type NotesInsights = {
  range: InsightsRange
  meetingsCount: number
  notesCount: number
  activeDays: number
  streakDays: number
  medianDurationMinutes: number | null
  /** Monday-first (0=Mon..6=Sun) in local time. Null until >= `MIN_MEETINGS_FOR_WEEKDAY` meetings exist. */
  weekdayCounts: number[] | null
  badges: InsightsBadgeId[]
}

const DAY_MS = 86_400_000

const localDayKey = (ms: number) => {
  const date = new Date(ms)
  const year = String(date.getFullYear())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

const localMondayIndex = (ms: number) => {
  const day = new Date(ms).getDay()

  return day === 0 ? 6 : day - 1
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)

  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

function computeStreak(dayKeys: Set<string>, nowMs: number): number {
  let streak = 0
  let cursor = nowMs

  if (!dayKeys.has(localDayKey(cursor))) cursor -= DAY_MS
  while (dayKeys.has(localDayKey(cursor))) {
    streak += 1
    cursor -= DAY_MS
  }

  return streak
}

/**
 * Computes private personal activity insights directly from the user's active Notes summaries
 * in local time (archived notes are excluded). Hides weekday distribution until at least 5
 * meetings exist so sparse data never misleads.
 */
export function computeNotesInsights(
  notes: readonly NoteSummary[],
  range: InsightsRange,
  nowMs = Date.now(),
): NotesInsights {
  const activeNotes = notes.filter((note) => !note.archived)
  const cutoffMs =
    range === '7d' ? nowMs - 6 * DAY_MS : range === '30d' ? nowMs - 29 * DAY_MS : null
  const scoped = activeNotes.filter((note) => {
    const created = Date.parse(note.createdAt)

    if (!Number.isFinite(created)) return false

    return cutoffMs === null || created >= cutoffMs
  })
  const meetings = scoped.filter((note) => note.category.trim().toLowerCase() === MEETINGS_CATEGORY)
  const allDays = new Set<string>()

  for (const note of scoped) {
    const created = Date.parse(note.createdAt)

    if (Number.isFinite(created)) allDays.add(localDayKey(created))
  }
  const durations = meetings
    .map((meeting) => parseMeetingDurationMinutes(meeting.preview))
    .filter((minutes): minutes is number => minutes !== null && minutes > 0)

  let weekdayCounts: number[] | null = null

  if (meetings.length >= MIN_MEETINGS_FOR_WEEKDAY) {
    const buckets = [0, 0, 0, 0, 0, 0, 0]

    for (const meeting of meetings) {
      const created = Date.parse(meeting.createdAt)

      if (Number.isFinite(created)) buckets[localMondayIndex(created)]! += 1
    }
    weekdayCounts = buckets
  }

  // Badges reflect all-time active milestones so filtering by range doesn't hide achievements.
  const allMeetings = activeNotes.filter(
    (note) => note.category.trim().toLowerCase() === MEETINGS_CATEGORY,
  )
  const distinctCategories = new Set(
    activeNotes.map((note) => note.category.trim().toLowerCase()).filter(Boolean),
  )
  const allTimeDays = new Set(
    activeNotes
      .map((note) => Date.parse(note.createdAt))
      .filter(Number.isFinite)
      .map(localDayKey),
  )
  const streakDays = computeStreak(allTimeDays, nowMs)
  const badges: InsightsBadgeId[] = []

  if (allMeetings.length >= 1) badges.push('first_meeting')
  if (allMeetings.length >= 5) badges.push('five_meetings')
  if (activeNotes.length >= 10) badges.push('ten_notes')
  if (distinctCategories.size >= 3) badges.push('three_categories')
  if (streakDays >= 7 || allTimeDays.size >= 7) badges.push('active_week')

  return {
    range,
    meetingsCount: meetings.length,
    notesCount: scoped.length,
    activeDays: allDays.size,
    streakDays,
    medianDurationMinutes: median(durations),
    weekdayCounts,
    badges,
  }
}
