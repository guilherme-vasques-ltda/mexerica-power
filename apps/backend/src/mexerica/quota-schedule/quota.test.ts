import { expect, test } from 'bun:test'

import { quotaScheduleReading } from './quota'
import { scheduleDecision } from './worker'

import type { BotRuntime } from '@/lib/agent/bot-presence'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const start = new Date('2026-08-17T10:00:00Z')
const reset = new Date('2026-08-17T14:00:00Z')
const later = new Date('2026-08-19T10:00:00Z')
const binding = { account: 'original-account', runtime: 'computer' }
const schedule = {
  binding,
  window: { id: 'first', usedPercent: 80 },
  resetAt: reset,
  deadline: new Date('2026-08-18T14:00:00Z'),
}

function report(now: Date, primary: number, secondary: number): BotRuntime {
  return {
    instance: {
      id: binding.runtime,
      provider: 'codex',
      local: {
        online: true,
        signedIn: true,
        usageAt: now.toISOString(),
        accountKey: binding.account,
        usageAccountKey: binding.account,
      },
    } as RuntimeInstance,
    quota: {
      provider: 'codex',
      runtimeId: binding.runtime,
      accountKey: binding.account,
      available: true,
      fetchedAt: now.toISOString(),
      windows: [
        { id: 'first', label: 'Primary', usedPercent: primary, resetsAt: reset.toISOString() },
        { id: 'second', label: 'Secondary', usedPercent: secondary, resetsAt: later.toISOString() },
      ],
    },
  }
}

test('offers the next known renewal with balance and waits for all exhausted windows otherwise', () => {
  expect(quotaScheduleReading(report(start, 80, 40), start)?.nextReset).toEqual(reset)
  expect(quotaScheduleReading(report(start, 100, 100), start)?.nextReset).toEqual(later)
  const unknown = report(start, 100, 20)

  unknown.quota!.windows[0]!.resetsAt = null
  expect(quotaScheduleReading(unknown, start)?.nextReset).toBeNull()
  expect(
    quotaScheduleReading(report(start, 80, 40), new Date(start.getTime() + 600_000))?.nextReset,
  ).toBeNull()
})

test('an older computer or a reading bound to another identity cannot offer a schedule', () => {
  const source = report(start, 80, 40)

  source.instance!.local!.usageAccountKey = undefined
  expect(quotaScheduleReading(source, start)).toBeNull()
  source.instance!.local!.usageAccountKey = 'previous-account'
  expect(quotaScheduleReading(source, start)).toBeNull()
})

test('dispatch needs a reading from the original account since the renewal', () => {
  const before = new Date(reset.getTime() - 1)
  const fresh = quotaScheduleReading(report(reset, 0, 40), reset)!

  expect(
    scheduleDecision(
      schedule,
      binding.runtime,
      quotaScheduleReading(report(before, 60, 40), before),
      reset,
    ).state,
  ).toBe('waiting')
  expect(scheduleDecision(schedule, binding.runtime, fresh, reset).state).toBe('ready')
  expect(
    scheduleDecision(schedule, binding.runtime, { ...fresh, account: 'different-account' }, reset)
      .state,
  ).toBe('failed')
  expect(scheduleDecision(schedule, 'another-computer', fresh, reset).state).toBe('failed')
  const newerLimit = quotaScheduleReading(report(reset, 0, 100), reset)

  expect(scheduleDecision(schedule, binding.runtime, newerLimit, reset).state).toBe('failed')
  expect(
    scheduleDecision(
      { ...schedule, deadline: new Date('2026-08-20') },
      binding.runtime,
      newerLimit,
      reset,
    ).resetAt,
  ).toEqual(later)
  expect(scheduleDecision(schedule, binding.runtime, null, schedule.deadline).state).toBe('failed')
})

test('a corrected renewal is honored even if that account still has usage remaining', () => {
  const corrected = new Date('2026-08-17T14:30:00Z')
  const current = report(reset, 81, 40)

  current.quota!.windows[0]!.resetsAt = corrected.toISOString()
  expect(
    scheduleDecision(schedule, binding.runtime, quotaScheduleReading(current, reset), reset),
  ).toEqual({
    state: 'waiting',
    resetAt: corrected,
  })
  const newPeriod = report(corrected, 1, 40)

  newPeriod.quota!.windows[0]!.resetsAt = '2026-08-17T19:30:00Z'
  expect(
    scheduleDecision(
      { ...schedule, resetAt: corrected },
      binding.runtime,
      quotaScheduleReading(newPeriod, corrected),
      corrected,
    ).state,
  ).toBe('ready')
})
