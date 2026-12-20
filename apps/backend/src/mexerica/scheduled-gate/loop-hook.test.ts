import { ObjectId } from 'mongodb'

import { describe, expect, test } from 'bun:test'

import { BACKOFF_MS, nextCheckAt } from '@/mexerica/loops/policy'

import { skipLoopAlarmByGate } from './loop-hook'

import type { ExecGate } from './types'

const OWNER = 'owner-loop-1'
const ALLOWLIST = [process.execPath]

function makeExecGate(exitCode: number): ExecGate {
  return {
    kind: 'exec',
    command: process.execPath,
    args: ['-e', `process.exit(${String(exitCode)})`],
    ownerConsent: { approvedBy: OWNER, approvedAt: new Date() },
  }
}

describe('skipLoopAlarmByGate', () => {
  test('ignores non-alarm and non-loop reminders', async () => {
    const called = { count: 0 }
    const deps = {
      findLoop: async () => {
        called.count += 1

        return null
      },
    }

    expect(
      await skipLoopAlarmByGate(
        { _id: new ObjectId(), kind: 'task', dedupeKey: 'loop-123' },
        new Date(),
        {},
        deps,
      ),
    ).toBe(false)
    expect(
      await skipLoopAlarmByGate(
        { _id: new ObjectId(), kind: 'alarm', dedupeKey: 'todo-123' },
        new Date(),
        {},
        deps,
      ),
    ).toBe(false)
    expect(called.count).toBe(0)
  })

  test('returns false when loop has no scheduledGate (backwards compatibility)', async () => {
    const skipped = await skipLoopAlarmByGate(
      { _id: new ObjectId(), kind: 'alarm', dedupeKey: 'loop-abc-1' },
      new Date(),
      { execGatesEnabled: true, execCommandAllowlist: ALLOWLIST },
      { findLoop: async () => ({ _id: new ObjectId(), userId: OWNER }) },
    )

    expect(skipped).toBe(false)
  })

  test('marks reminder skipped and returns true when gate skips (0 tokens)', async () => {
    const reminderId = new ObjectId()
    const now = new Date('2026-12-19T02:00:00Z')
    let marked: { id: ObjectId; at: Date } | undefined
    const skipped = await skipLoopAlarmByGate(
      { _id: reminderId, kind: 'alarm', dedupeKey: 'loop-abc-1' },
      now,
      { execGatesEnabled: true, execCommandAllowlist: ALLOWLIST },
      {
        findLoop: async () => ({
          _id: new ObjectId(),
          userId: OWNER,
          scheduledGate: makeExecGate(2),
        }),
        markSkipped: async (id, at) => {
          marked = { id, at }
        },
      },
    )

    expect(skipped).toBe(true)
    expect(marked).toEqual({ id: reminderId, at: now })
  })

  test('returns false without marking skipped when gate passes', async () => {
    let marked = false
    const skipped = await skipLoopAlarmByGate(
      { _id: new ObjectId(), kind: 'alarm', dedupeKey: 'loop-abc-1' },
      new Date(),
      { execGatesEnabled: true, execCommandAllowlist: ALLOWLIST },
      {
        findLoop: async () => ({
          _id: new ObjectId(),
          userId: OWNER,
          scheduledGate: makeExecGate(0),
        }),
        markSkipped: async () => {
          marked = true
        },
      },
    )

    expect(skipped).toBe(false)
    expect(marked).toBe(false)
  })

  test('loop nextCheckAt backs off as gateSkips accumulate even while checks stays 0', () => {
    const now = new Date('2026-12-19T02:00:00Z')
    const deadlineAt = new Date('2026-12-26T02:00:00Z')
    const afterTwoSkips = nextCheckAt({ checks: 0, gateSkips: 2, maxChecks: 8, deadlineAt }, now)

    expect(afterTwoSkips?.getTime()).toBe(now.getTime() + BACKOFF_MS[1]!)
  })
})
