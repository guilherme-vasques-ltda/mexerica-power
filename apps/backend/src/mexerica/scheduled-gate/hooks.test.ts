import { ObjectId } from 'mongodb'

import { describe, expect, test } from 'bun:test'

import { evaluateScheduledGate } from './evaluate'
import { shouldRunScheduledTrigger } from './trigger-hook'

import type { ExecGate } from './types'

const OWNER = 'owner-1'
const ALLOWLIST = [process.execPath]

function makeExecGate(exitCode: number, approvedBy = OWNER): ExecGate {
  return {
    kind: 'exec',
    command: process.execPath,
    args: ['-e', `process.exit(${String(exitCode)})`],
    ownerConsent: { approvedBy, approvedAt: new Date() },
  }
}

describe('evaluateScheduledGate', () => {
  test('skips exec gate when server flag MEXERICA_SCHEDULED_EXEC_GATES is false', async () => {
    const result = await evaluateScheduledGate(makeExecGate(0), {
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: 'trig-1',
      execGatesEnabled: false,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('exec_gates_disabled')
    expect(result.errored).toBe(true)
  })

  test('skips exec gate when ownerConsent does not match ownerUserId', async () => {
    const result = await evaluateScheduledGate(makeExecGate(0, 'other-user'), {
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: 'trig-1',
      execGatesEnabled: true,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('owner_consent_missing')
    expect(result.errored).toBe(true)
  })

  test('runs exec gate when flag is enabled, command is allowlisted, and ownerConsent matches', async () => {
    const pass = await evaluateScheduledGate(makeExecGate(0), {
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: 'trig-1',
      execGatesEnabled: true,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(pass.decision).toBe('pass')

    const skip = await evaluateScheduledGate(makeExecGate(1), {
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: 'trig-1',
      execGatesEnabled: true,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(skip.decision).toBe('skip')
    expect(skip.reason).toBe('non_zero_exit')
    expect(skip.errored).toBeUndefined()
  })
})

describe('shouldRunScheduledTrigger', () => {
  const triggerWithSkipGate = {
    _id: new ObjectId(),
    userId: OWNER,
    scheduledGate: makeExecGate(1),
  }
  const triggerWithPassGate = {
    _id: new ObjectId(),
    userId: OWNER,
    scheduledGate: makeExecGate(0),
  }
  const triggerWithoutGate = {
    _id: new ObjectId(),
    userId: OWNER,
  }

  test('always runs when trigger has no scheduledGate (backwards compatibility)', async () => {
    expect((await shouldRunScheduledTrigger(triggerWithoutGate, 'scheduled')).run).toBe(true)
  })

  test('always bypasses gate for manual, webhook, and event runs', async () => {
    for (const runKind of ['manual', 'webhook', 'event'] as const) {
      const outcome = await shouldRunScheduledTrigger(triggerWithSkipGate, runKind, {
        execGatesEnabled: true,
        execCommandAllowlist: ALLOWLIST,
      })

      expect(outcome.run).toBe(true)
      expect(outcome.result).toBeUndefined()
    }
  })

  test('skips scheduled run when gate returns skip, runs when gate returns pass', async () => {
    const skipped = await shouldRunScheduledTrigger(triggerWithSkipGate, 'scheduled', {
      execGatesEnabled: true,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(skipped.run).toBe(false)
    expect(skipped.result?.decision).toBe('skip')

    const passed = await shouldRunScheduledTrigger(triggerWithPassGate, 'scheduled', {
      execGatesEnabled: true,
      execCommandAllowlist: ALLOWLIST,
    })

    expect(passed.run).toBe(true)
    expect(passed.result?.decision).toBe('pass')
  })
})
