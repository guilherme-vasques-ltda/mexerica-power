import assert from 'node:assert/strict'
import test from 'node:test'

import { usageImageSummary, usageImageWindow } from './summary.ts'

import type { TeamUsageRow } from '../../types/usage'

function row(time: string, totalTokens: number): TeamUsageRow {
  return {
    keys: { time, member: 'private-account', conversation: 'private-conversation' },
    totalTokens,
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd: 123.45,
  }
}

test('uses 30 local calendar days across a month and daylight saving transition', () => {
  const saved = process.env.TZ

  process.env.TZ = 'America/New_York'
  try {
    const { query, days } = usageImageWindow(new Date('2026-04-01T16:00:00Z'))

    assert.deepEqual(query, {
      from: '2026-03-03T05:00:00.000Z',
      to: '2026-04-02T04:00:00.000Z',
      timeZone: 'America/New_York',
      bucket: 'day',
    })
    assert.equal(days.length, 30)
    assert.equal(days[5], '2026-03-08T05:00:00.000Z')
    assert.equal(days[6], '2026-03-09T04:00:00.000Z')
    assert.equal(days.at(-1), '2026-04-01T04:00:00.000Z')
  } finally {
    if (saved === undefined) delete process.env.TZ
    else process.env.TZ = saved
  }
})

test('keeps only range, count and relative daily totals for the image', () => {
  const { days } = usageImageWindow(new Date(2026, 11, 29))
  const totals = days.slice(0, 18).map((date) => row(date, 800))
  const summary = usageImageSummary(days, [...totals, row(days[0]!, 800)])

  assert.deepEqual(summary, {
    from: days[0],
    through: days.at(-1),
    activeDays: 18,
    distribution: [1, ...Array<number>(17).fill(0.5), ...Array<number>(12).fill(0)],
  })
  assert.equal(
    usageImageSummary(
      days,
      days.map((day) => row(day, 1)),
    )?.activeDays,
    30,
  )
})

test('keeps zero distinct from no records and invalid or out-of-range totals', () => {
  const { days } = usageImageWindow(new Date(2026, 11, 29))

  assert.equal(usageImageSummary(days, []), null)
  assert.equal(usageImageSummary(days, [row(days[0]!, 0)])?.activeDays, 0)
  assert.equal(usageImageSummary(days, [row('2020-01-01T00:00:00.000Z', 12)]), undefined)
  assert.equal(usageImageSummary(days, [row(days[0]!, Number.NaN)]), undefined)
  assert.equal(usageImageSummary(days, [{ ...row(days[0]!, 12), keys: {} }]), undefined)
  assert.equal(usageImageSummary(days, [row('not a date', 12)]), undefined)
})

test('counts a day the server starts an hour earlier or later', () => {
  const { days } = usageImageWindow(new Date(2026, 11, 29))
  const moved = (day: string, hours: number) =>
    new Date(Date.parse(day) + hours * 3_600_000).toISOString()
  const summary = usageImageSummary(days, [
    row(moved(days[0]!, -1), 400),
    row(moved(days[1]!, 1), 800),
    row(moved(days.at(-1)!, -1), 800),
  ])

  assert.equal(summary?.activeDays, 3)
  assert.deepEqual(summary?.distribution, [0.5, 1, ...Array<number>(27).fill(0), 1])
})

test('keeps the hour that the server places just outside the period', () => {
  const { days } = usageImageWindow(new Date(2026, 11, 29))
  const at = (day: string, hours: number) =>
    new Date(Date.parse(day) + hours * 3_600_000).toISOString()
  const summary = usageImageSummary(days, [
    row(at(days[0]!, -23), 400),
    row(at(days[0]!, 1), 400),
    row(at(days.at(-1)!, 23), 800),
  ])

  assert.deepEqual(summary?.distribution, [1, ...Array<number>(28).fill(0), 1])
  assert.equal(usageImageSummary(days, [row(at(days[0]!, -47), 1)]), undefined)
})
