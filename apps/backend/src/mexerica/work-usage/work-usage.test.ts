import { describe, expect, test } from 'bun:test'

import { summarizeWorkUsage, workUsageWindow } from './report'

import type { WorkUsageRow } from './report'

const asOfDecember = new Date('2027-01-01T02:59:00Z')
const asOfJanuary = new Date('2027-01-05T12:00:00Z')
const zone = 'America/Sao_Paulo'
const authors = new Set(['one', 'two'])

const direct: WorkUsageRow[] = [1, 2, 3].map((day) => ({
  sessionId: `old-${day}`,
  createdAt: new Date('2026-11-29T12:00:00Z'),
  projectBotId: 'one',
  taskReport: { at: new Date(`2026-12-0${day}T12:00:00Z`), status: 'done' },
}))

const newer: WorkUsageRow[] = Array.from({ length: 10 }, (_, i) => ({
  sessionId: `new-${String(i + 1)}`,
  createdAt: new Date('2026-12-01T03:00:00Z'),
  projectBotId: i === 5 ? 'two' : 'one',
  ...(i !== 0 ? { parentSessionId: 'one' } : {}),
  ...(i === 5 ? { botTopicOf: 'one' } : {}),
  taskReport: { at: new Date('2026-12-31T18:00:00Z'), status: i < 6 ? 'done' : 'ready' },
  ...(i === 0
    ? {
        approvalCards: [
          {
            askedAt: new Date('2026-12-30T12:00:00Z'),
            resolvedAt: new Date('2026-12-31T12:00:00Z'),
            decision: 'allow',
          },
        ],
      }
    : {}),
}))

const month = (date: Date, key = '2026-12') => workUsageWindow(key, zone, date)

describe('work usage reconciles task records as of the read', () => {
  test('nine completed in the month and six of ten December tasks complete in the same view', () => {
    const noReport = { sessionId: 'empty-chat', createdAt: new Date('2026-12-02T03:00:00Z') }
    const counts = summarizeWorkUsage([...direct, ...newer, noReport], month(asOfDecember), authors)

    expect(counts).toEqual({
      reportedDoneInMonth: 9,
      fromBeforeMonth: 3,
      createdInMonth: 10,
      createdInMonthDoneNow: 6,
      direct: 4,
      delegated: 5,
      helpRecorded: 1,
      helpUnknown: 8,
      unknownAuthor: 1,
    })
    expect(
      summarizeWorkUsage([...direct, ...newer], month(asOfDecember), authors, 'one'),
    ).toMatchObject({ reportedDoneInMonth: 8, createdInMonth: 9, createdInMonthDoneNow: 5 })
    expect(
      summarizeWorkUsage([...direct, ...newer], month(asOfDecember), authors, 'unknown'),
    ).toMatchObject({ reportedDoneInMonth: 1, createdInMonth: 1, createdInMonthDoneNow: 1 })
  })

  test('a completion at local January midnight changes only January and the December cohort', () => {
    const january = newer.map((row) =>
      row.sessionId === 'new-7'
        ? { ...row, taskReport: { at: new Date('2027-01-01T03:00:00Z'), status: 'done' } }
        : row,
    )

    expect(month(asOfJanuary).to.toISOString()).toBe('2027-01-01T03:00:00.000Z')
    expect(summarizeWorkUsage([...direct, ...january], month(asOfJanuary), authors)).toMatchObject({
      reportedDoneInMonth: 9,
      createdInMonth: 10,
      createdInMonthDoneNow: 7,
    })
    expect(
      summarizeWorkUsage([...direct, ...january], month(asOfJanuary, '2027-01'), authors),
    ).toMatchObject({ reportedDoneInMonth: 1, fromBeforeMonth: 1, createdInMonth: 0 })
    expect(
      summarizeWorkUsage([...direct, ...january], month(asOfJanuary, '2026-10'), authors),
    ).toMatchObject({ reportedDoneInMonth: 0, createdInMonth: 0 })
  })

  test('reopened work leaves the snapshot until its new completion', () => {
    const reopened = newer.map((row) =>
      row.sessionId === 'new-1'
        ? { ...row, taskReport: { at: new Date('2026-12-31T19:00:00Z'), status: 'ready' } }
        : row,
    )

    expect(
      summarizeWorkUsage([...direct, ...reopened], month(asOfDecember), authors),
    ).toMatchObject({ reportedDoneInMonth: 8, createdInMonthDoneNow: 5, helpRecorded: 0 })
    const doneAgain = reopened.map((row) =>
      row.sessionId === 'new-1'
        ? { ...row, taskReport: { at: new Date('2026-12-31T20:00:00Z'), status: 'done' } }
        : row,
    )

    expect(
      summarizeWorkUsage([...direct, ...doneAgain], month(asOfDecember), authors),
    ).toMatchObject({ reportedDoneInMonth: 9, createdInMonthDoneNow: 6 })
  })
})
