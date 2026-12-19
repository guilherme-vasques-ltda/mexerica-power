import assert from 'node:assert/strict'
import test from 'node:test'

import { computeNotesInsights, MIN_MEETINGS_FOR_WEEKDAY } from './insights.ts'

import type { NoteSummary } from './notes.ts'

const NOW = Date.parse('2026-12-19T15:00:00.000Z')

const makeNote = (id: string, category: string, daysAgo: number, preview = ''): NoteSummary => {
  const date = new Date(NOW - daysAgo * 86_400_000).toISOString()

  return {
    id,
    rev: 1,
    title: `Note ${id}`,
    category,
    preview,
    createdAt: date,
    updatedAt: date,
  }
}

test('hides weekday distribution until at least 5 meetings exist in the selected range', () => {
  const few = [
    makeNote('1', 'meetings', 1, '2026-12-18 · 20 min · Local'),
    makeNote('2', 'meetings', 2, '2026-12-17 · 40 min · Local'),
    makeNote('3', 'personal', 0, 'Idea'),
  ]
  const insights = computeNotesInsights(few, '30d', NOW)

  assert.equal(insights.meetingsCount, 2)
  assert.equal(insights.notesCount, 3)
  assert.equal(insights.medianDurationMinutes, 30)
  assert.equal(insights.weekdayCounts, null)
  assert.ok(insights.badges.includes('first_meeting'))
  assert.ok(!insights.badges.includes('five_meetings'))
})

test('shows weekday distribution and milestone badges once threshold is met', () => {
  const notes = [
    ...Array.from({ length: MIN_MEETINGS_FOR_WEEKDAY }, (_, index) =>
      makeNote(`m${index}`, 'meetings', index, '2026-12-19 · 30 min · Local'),
    ),
    makeNote('p1', 'personal', 5),
    makeNote('w1', 'work', 6),
    makeNote('r1', 'remember', 7),
    makeNote('r2', 'work', 8),
    makeNote('r3', 'personal', 9),
  ]
  const insights = computeNotesInsights(notes, '30d', NOW)

  assert.equal(insights.meetingsCount, 5)
  assert.equal(insights.weekdayCounts?.length, 7)
  assert.equal(
    insights.weekdayCounts?.reduce((sum, count) => sum + count, 0),
    5,
  )
  assert.ok(insights.badges.includes('five_meetings'))
  assert.ok(insights.badges.includes('ten_notes'))
  assert.ok(insights.badges.includes('three_categories'))
})

test('excludes archived notes and handles meetings with no duration', () => {
  const archivedMeeting = { ...makeNote('arch', 'meetings', 1, '30 min'), archived: true }
  const noDuration = makeNote('nd', 'meetings', 0, 'Quick call without duration label')
  const insights = computeNotesInsights([archivedMeeting, noDuration], '30d', NOW)

  assert.equal(insights.meetingsCount, 1)
  assert.equal(insights.notesCount, 1)
  assert.equal(insights.medianDurationMinutes, null)
  assert.ok(insights.badges.includes('first_meeting'))
})
