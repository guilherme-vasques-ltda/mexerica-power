import assert from 'node:assert/strict'
import test from 'node:test'

import { nextRunLine } from './nextRunLine.ts'

const now = new Date('2026-12-23T13:00:00Z')
const cron = { triggerType: 'cron' as const, cronExpression: '0 1 * * 5' }

test('the next run names the weekday, date, time and zone of the person', () => {
  // 01:00 UTC on Friday is still Thursday evening in São Paulo.
  const line = nextRunLine(cron, 'America/Sao_Paulo', now) ?? ''

  assert.match(line, /^Next run: Thursday, December 24, 2026/)
  assert.match(line, /10:00|22:00/)
  assert.match(line, /GMT-3/)
  assert.match(nextRunLine(cron, 'UTC', now) ?? '', /Friday, December 25, 2026.*UTC/)
})

test('a rule kept in its own zone follows that zone', () => {
  const line = nextRunLine(
    { ...cron, cronExpression: '0 9 * * 1', timeZone: 'Europe/Lisbon' },
    'UTC',
    now,
  )

  assert.match(line ?? '', /Monday, December 28, 2026.*09:00|Monday, December 28, 2026.*9:00/)
})

test('webhooks and rules with no run left promise nothing', () => {
  assert.equal(nextRunLine({ triggerType: 'webhook' }, 'UTC', now), undefined)
  assert.equal(
    nextRunLine({ triggerType: 'cron', cronExpression: '0 9 30 2 *' }, 'UTC', now),
    undefined,
  )
})
