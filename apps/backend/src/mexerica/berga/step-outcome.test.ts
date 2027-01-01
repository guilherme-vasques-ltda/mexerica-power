import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { finalStatus } from './dispatch-deliver'
import { isSatisfied, requestView } from './dispatch-store'
import { isSettled } from './run-crash'
import { outcomeStatus, readStepOutcome } from './step-outcome'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

const outcome = {
  outcome: 'done',
  evidence: 'Contract signed in March, page 2 checked.',
  remaining: 'Archive the folder tomorrow.',
}
const summary = 'Contract saved and checked.'
const at = new Date('2026-12-19T12:00:00Z')

describe('step outcome', () => {
  test('reads the four kinds with strict types and clips long text', () => {
    for (const kind of ['done', 'blocked', 'incomplete', 'handoff_needed'] as const) {
      const parsed = readStepOutcome(
        { outcome: kind, evidence: ' checked the source ', remaining: ' next step ' },
        '  summary  ',
      )

      expect(parsed).toEqual({
        kind,
        summary: 'summary',
        evidence: 'checked the source',
        remaining: 'next step',
      })
      expect(outcomeStatus(kind)).toBe(kind === 'done' ? 'done' : 'blocked')
    }
    expect(readStepOutcome({ ...outcome, remaining: undefined }, summary)?.remaining).toBe('')
    expect(readStepOutcome({ outcome: 'done', evidence: 'ok' }, summary)?.remaining).toBe('')
    const long = readStepOutcome(
      { outcome: 'blocked', evidence: 'e'.repeat(9000), remaining: 'r'.repeat(9000) },
      's'.repeat(9000),
    )!

    expect(long.evidence).toHaveLength(2000)
    expect(long.remaining).toHaveLength(1000)
    expect(long.summary).toHaveLength(1500)
    expect(long.evidence.endsWith('…')).toBe(true)
  })

  test('refuses missing, mistyped or incomplete outcomes and keeps text plain', () => {
    expect(readStepOutcome(undefined, summary)).toBeNull()
    expect(readStepOutcome([], summary)).toBeNull()
    expect(readStepOutcome({ ...outcome, outcome: 'canceled' }, summary)).toBeNull()
    expect(readStepOutcome({ ...outcome, outcome: undefined }, summary)).toBeNull()
    expect(readStepOutcome({ ...outcome, evidence: 42 }, summary)).toBeNull()
    expect(readStepOutcome({ ...outcome, evidence: '   ' }, summary)).toBeNull()
    expect(readStepOutcome({ ...outcome, remaining: 42 }, summary)).toBeNull()
    expect(readStepOutcome(outcome, '')).toBeNull()
    expect(readStepOutcome(outcome, 12)).toBeNull()
    expect(
      readStepOutcome({ outcome: 'blocked', evidence: 'seen', remaining: '   ' }, summary),
    ).toBeNull()
    expect(readStepOutcome({ outcome: 'incomplete', evidence: 'seen' }, summary)).toBeNull()
    expect(
      readStepOutcome(
        { outcome: 'done', evidence: '<b>bold</b>\u0000 text', remaining: '' },
        '<i>summary</i>',
      ),
    ).toEqual({
      kind: 'done',
      summary: '<i>summary</i>',
      evidence: '<b>bold</b> text',
      remaining: '',
    })
  })
})

const step = (extra: Partial<StoredStep> = {}): StoredStep => ({
  index: 0,
  botId: 'bot-1',
  title: 'Check contract',
  prompt: 'secret prompt',
  dependsOn: [],
  key: 'berga:key',
  sessionId: 'task-1',
  status: 'done',
  prepared: true,
  ...extra,
})
const doc = (stored: StoredStep): BergaRequestDoc => ({
  _id: 'request-1',
  userId: 'user-1',
  teamId: 'team-1',
  originSessionId: 'origin-1',
  turnKey: 'turn',
  stepsHash: 'hash',
  locale: 'pt-BR',
  title: 'Request',
  status: 'done',
  steps: [stored],
  createdAt: at,
  updatedAt: at,
  deadlineAt: at,
})

describe('request view with and without outcomes', () => {
  test('an old request without an outcome still views as before', () => {
    const view = requestView(doc(step()))

    expect(view.steps[0]).toMatchObject({ status: 'done', sessionId: 'task-1' })
    expect(view.steps[0]?.outcome).toBeUndefined()
    expect(view.steps[0]?.held).toBeUndefined()
    expect(JSON.stringify(view)).not.toContain('secret prompt')
  })

  test('only an open, unpaused request offers the original prepared Task after interruption', () => {
    const crashed = step({ status: 'failed', reasonCode: 'run_crashed' })
    const open: BergaRequestDoc = {
      ...doc(crashed),
      status: 'running',
      deadlineAt: new Date(Date.now() + 60_000),
    }

    expect(requestView(open).steps[0]).toMatchObject({
      sessionId: 'task-1',
      canOpenInterruptedTask: true,
    })
    expect(requestView(open, 'model').steps[0]?.canOpenInterruptedTask).toBeUndefined()
    for (const closed of [
      { ...open, status: 'stopped' as const },
      { ...open, pausedAt: at },
      { ...open, stopRequestedAt: at },
      { ...open, expiringAt: at },
      { ...open, deadlineAt: at },
      { ...open, steps: [{ ...crashed, prepared: false }] },
      { ...open, steps: [{ ...crashed, status: 'running' as const }] },
      { ...open, steps: [{ ...crashed, reasonCode: 'stalled_after_retry' as const }] },
    ]) {
      expect(requestView(closed).steps[0]?.canOpenInterruptedTask).toBeUndefined()
    }
  })

  test('the owner view exposes the outcome and held flag; the model view keeps evidence and remaining out', () => {
    const stored = step({
      outcome: {
        kind: 'incomplete',
        summary,
        evidence: outcome.evidence,
        remaining: outcome.remaining,
        reportId: 'report-1',
        at,
      },
      heldReport: { status: 'waiting', summary: 'Old question', reportId: 'report-2', at },
    })
    const person = requestView(doc(stored))
    const model = requestView(doc(stored), 'model')

    expect(person.steps[0]).toMatchObject({
      status: 'done',
      held: true,
      outcome: {
        kind: 'incomplete',
        summary,
        evidence: outcome.evidence,
        remaining: outcome.remaining,
        at: at.toISOString(),
      },
    })
    expect(model.steps[0]).toMatchObject({
      status: 'done',
      held: true,
      outcome: { kind: 'incomplete', summary, at: at.toISOString() },
    })
    expect(model.steps[0]?.outcome?.evidence).toBeUndefined()
    expect(model.steps[0]?.outcome?.remaining).toBeUndefined()
    expect(JSON.stringify(model)).not.toContain(outcome.evidence)
    expect(JSON.stringify(model)).not.toContain(outcome.remaining)
  })

  test('missing evidence is neither settled nor satisfied when structured outcomes are enabled', () => {
    const before = config.mexericaBergaOutcomes
    const held = { status: 'ready', reasonCode: 'missing_outcome' } as StoredStep
    const intentional = { status: 'ready' } as StoredStep

    try {
      config.mexericaBergaOutcomes = true
      expect(isSatisfied(held)).toBe(false)
      expect(isSettled(held)).toBe(false)
      expect(finalStatus([held], false)).not.toBe('done')
      expect(isSatisfied(intentional)).toBe(true)
      expect(isSettled(intentional)).toBe(true)
      expect(finalStatus([intentional], false)).toBe('done')

      config.mexericaBergaOutcomes = false
      expect(isSatisfied(held)).toBe(true)
      expect(isSettled(held)).toBe(true)
    } finally {
      config.mexericaBergaOutcomes = before
    }
  })

  test('outcome kinds keep the old status compatibility and blocked never satisfies dependsOn', () => {
    for (const kind of ['blocked', 'incomplete', 'handoff_needed'] as const) {
      const status = outcomeStatus(kind)

      expect(status).toBe('blocked')
      expect(isSatisfied({ status })).toBe(false)
    }
    expect(isSatisfied({ status: outcomeStatus('done') })).toBe(true)
  })
})

test('waiting dependencies follow the same request as each prerequisite completes', () => {
  const dependency = step({ status: 'running', title: 'Check prices' })
  const other = step({ index: 1, status: 'waiting', title: 'Check stock' })
  const pending = step({ index: 2, status: 'pending', dependsOn: [0, 1] })
  const live = {
    ...doc(dependency),
    status: 'running' as const,
    steps: [dependency, other, pending],
    deadlineAt: new Date(Date.now() + 60_000),
  }

  expect(requestView(live).steps[2]?.blockedBy).toEqual([0, 1])
  expect(requestView(live, 'model').steps[2]?.blockedBy).toBeUndefined()
  expect(requestView({ ...live, pausedAt: at }).steps[2]?.blockedBy).toBeUndefined()
  expect(requestView({ ...live, status: 'stopped' }).steps[2]?.blockedBy).toBeUndefined()

  dependency.status = 'done'
  expect(requestView(live).steps[2]?.blockedBy).toEqual([1])
  other.status = 'ready'
  expect(requestView(live).steps[2]?.blockedBy).toEqual([])
  pending.status = 'starting'
  expect(requestView(live).steps[2]?.blockedBy).toBeUndefined()
  pending.status = 'pending'
  dependency.status = 'failed'
  other.status = 'waiting'
  expect(requestView(live).steps[2]?.blockedBy).toEqual([])
  pending.status = 'skipped'
  pending.reason = 'A step it depends on did not finish.'
  expect(requestView(live).steps[2]).toMatchObject({ status: 'skipped', reason: pending.reason })
})

test('a claimed recovery is visible without asserting the task restarted', () => {
  const claimed = doc(step({ status: 'running', retriedAt: at }))

  expect(requestView(claimed).steps[0]?.recoveryAttempted).toBe(true)
  expect(requestView(claimed, 'model').steps[0]?.recoveryAttempted).toBeUndefined()
  expect(requestView(doc(step({ status: 'running' }))).steps[0]?.recoveryAttempted).toBeUndefined()
  expect(
    requestView(doc(step({ status: 'failed', retriedAt: at }))).steps[0]?.recoveryAttempted,
  ).toBeUndefined()
})
