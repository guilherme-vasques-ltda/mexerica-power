import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'


import { evaluateScheduledGate } from './evaluate'
import { shouldRunScheduledTrigger } from './trigger-hook'

import type { ExecGate } from './types'
import type { HostLookup, pinnedRequest } from '@/lib/net/safe-outbound'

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

describe('evaluateScheduledGate http', () => {
  const gate = { kind: 'http', url: 'https://gate.example.com/ok' } as const

  function recorder() {
    const calls: unknown[] = []
    const request = ((input: unknown) => {
      calls.push(input)

      return Promise.resolve(new Response('ok'))
    }) as typeof pinnedRequest
    const lookup: HostLookup = () => Promise.resolve([{ address: '93.184.215.14', family: 4 }])

    return { calls, request, lookup }
  }

  test('makes no request while the server keeps http gates off (the default), even for a stored gate', async () => {
    const { calls, request, lookup } = recorder()
    const result = await evaluateScheduledGate(gate, {
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: 'trig-1',
      request,
      lookup,
    })

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('http_gates_disabled')
    expect(result.errored).toBe(true)
    expect(calls).toHaveLength(0)
  })

  test('runs the pinned request once the server turns http gates on', async () => {
    const { calls, request, lookup } = recorder()
    const result = await evaluateScheduledGate(gate, {
      ownerUserId: OWNER,
      source: 'loop',
      sourceId: 'loop-1',
      httpGatesEnabled: true,
      request,
      lookup,
    })

    expect(result.decision).toBe('pass')
    expect(calls).toHaveLength(1)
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
