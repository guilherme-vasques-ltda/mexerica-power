import { describe, expect, test } from 'bun:test'

import { crashedStepNext, isCrash, isSettled, markRunCrashed, resumeCrashedStep } from './run-crash'

import type { StoredStep } from './dispatch-store'

const scope = { userId: 'u', teamId: 't', sessionId: 'task-1' }

function fakeRequests(locale = 'en') {
  const calls: {
    filter: Record<string, unknown>
    update: Record<string, Record<string, unknown>>
  }[] = []

  return {
    calls,
    findOne: async () => ({ _id: 'r1', locale }),
    updateOne: async (
      filter: Record<string, unknown>,
      update: Record<string, Record<string, unknown>>,
    ) => {
      calls.push({ filter, update })

      return { matchedCount: 1, modifiedCount: 1 }
    },
  }
}

describe('a run that ends unexpectedly marks its step Falhou at once (MEP-715)', () => {
  test('an error or a timeout is a crash; a cancel is not', () => {
    expect(isCrash('error')).toBe(true)
    expect(isCrash('timeout')).toBe(true)
    expect(isCrash('cancelled')).toBe(false)
  })

  test('a crash fails only the running step of that Task, in a request that is running and not paused', async () => {
    const requests = fakeRequests()
    const at = new Date('2026-12-14T12:00:00.000Z')

    expect(await markRunCrashed(scope, 'error', requests as never, at)).toBe(true)
    expect(requests.calls).toEqual([
      {
        filter: {
          _id: 'r1',
          status: 'running',
          pausedAt: { $exists: false },
          stopRequestedAt: { $exists: false },
          steps: { $elemMatch: { sessionId: 'task-1', status: 'running' } },
        },
        update: {
          $set: {
            'steps.$[step].status': 'failed',
            'steps.$[step].reasonCode': 'run_crashed',
            'steps.$[step].reason': expect.stringContaining('ended unexpectedly'),
            'steps.$[step].crashedAt': at,
            'steps.$[step].lastCrashAt': at,
            updatedAt: at,
          },
        },
      },
    ])
  })

  test('a cancel, a pause or a stop never becomes Falhou', async () => {
    const requests = fakeRequests()

    expect(await markRunCrashed(scope, 'cancelled', requests as never)).toBe(false)
    expect(requests.calls).toEqual([])
  })
})

describe('the failure is said in the person’s language', () => {
  test('a request in Portuguese reads Falhou, in Spanish Falló, otherwise English', async () => {
    for (const [locale, word] of [
      ['pt-BR', /^Falhou/],
      ['es', /^Falló/],
      ['en', /^Failed/],
      ['xx', /^Failed/],
    ] as const) {
      const requests = fakeRequests(locale)

      await markRunCrashed(scope, 'error', requests as never)
      expect(String(requests.calls[0]?.update.$set?.['steps.$[step].reason'])).toMatch(word)
    }
  })

  test('no running request for that Task, nothing is written', async () => {
    const requests = { ...fakeRequests(), findOne: async () => null }

    expect(await markRunCrashed(scope, 'error', requests as never)).toBe(false)
    expect(requests.calls).toEqual([])
  })
})

describe('a crashed step comes back when its Task resumes', () => {
  const crashedAt = new Date('2026-12-14T12:00:00.000Z')
  const crashed = {
    status: 'failed',
    reasonCode: 'run_crashed',
    sessionId: 'task-1',
    crashedAt,
  } as StoredStep

  test('a crashed step waits, returns to running when a run is active again, and stays failed and resumable however long it waits', () => {
    expect(
      crashedStepNext(crashed, { active: false, now: new Date('2026-12-14T12:01:00.000Z') }),
    ).toBe('wait')
    expect(
      crashedStepNext(crashed, { active: true, now: new Date('2026-12-14T12:01:00.000Z') }),
    ).toBe('resume')
    expect(
      crashedStepNext(crashed, { active: false, now: new Date('2026-12-14T13:06:00.000Z') }),
    ).toBe('wait')
    expect(
      crashedStepNext({ status: 'failed' } as StoredStep, { active: true, now: crashedAt }),
    ).toBe('none')
    expect(
      crashedStepNext({ status: 'running' } as StoredStep, { active: true, now: crashedAt }),
    ).toBe('none')
  })

  test('only a crashed failure keeps its request open', () => {
    expect(isSettled(crashed)).toBe(false)
    expect(isSettled({ status: 'failed' } as StoredStep)).toBe(true)
    expect(isSettled({ status: 'running' } as StoredStep)).toBe(false)
    expect(isSettled({ status: 'done' } as StoredStep)).toBe(true)
  })

  test('resume cannot overwrite a newer method wait or recheck', async () => {
    const requests = fakeRequests()
    const methodResumeAt = new Date('2026-12-14T11:59:00.000Z')

    await resumeCrashedStep(
      { _id: 'r1' } as never,
      { ...crashed, index: 2, methodResumeAt },
      requests as never,
    )
    expect(requests.calls[0]?.filter).toMatchObject({
      'steps.2.methodWait': { $exists: false },
      'steps.2.methodResumeAt': methodResumeAt,
    })
  })

  test('resuming moves the step back to running and clears the crash', async () => {
    const requests = fakeRequests()
    const at = new Date('2026-12-14T12:02:00.000Z')

    await resumeCrashedStep({ _id: 'r1' } as never, { ...crashed, index: 2 }, requests as never, at)
    expect(requests.calls).toEqual([
      {
        filter: {
          _id: 'r1',
          status: 'running',
          pausedAt: { $exists: false },
          stopRequestedAt: { $exists: false },
          deadlineAt: { $gt: at },
          'steps.2.status': 'failed',
          'steps.2.reasonCode': 'run_crashed',
          'steps.2.sessionId': 'task-1',
          'steps.2.crashedAt': crashedAt,
          'steps.2.methodWait': { $exists: false },
          'steps.2.methodResumeAt': { $exists: false },
        },
        update: {
          $set: { 'steps.2.status': 'running', updatedAt: at },
          $unset: {
            'steps.2.reason': '',
            'steps.2.reasonCode': '',
            'steps.2.crashedAt': '',
            'steps.2.finishedAt': '',
          },
        },
      },
    ])
  })
})
