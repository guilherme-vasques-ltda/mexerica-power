import { expect, test } from 'bun:test'

import { ReadLearning } from './learning'
import { rehearse } from './rehearse'
import {
  fictionalSettings as settings,
  observationFixture,
  runSimulation,
  week,
} from './simulation'

const slot = (number: number) => week(number).fire.slot

test('begin with ordinary reads and propose only the shared prefix of distinct completed schedules', () => {
  const learning = new ReadLearning(settings)
  const first = week(1)

  expect(rehearse(learning, first).queries).toEqual({ early: 0, ordinary: 2 })
  expect(learning.proposal(settings, slot(1) + 1000)).toBeUndefined()
  rehearse(learning, first)
  rehearse(learning, week(2, { fire: { ...week(2).fire, kind: 'manual' } }))
  rehearse(learning, week(2, { incomplete: true }))
  rehearse(learning, week(2, { skip: true }))
  rehearse(learning, week(2, { unavailable: 'tasks' }))
  expect(learning.proposal(settings, slot(2) + 1000)).toBeUndefined()
  rehearse(learning, week(2, { steps: ['calendar', 'other', 'tasks'] }))

  expect(learning.proposal(settings, slot(2) + 1000)).toMatchObject({
    account: settings.account,
    routine: settings.routine,
    lookups: ['calendar'],
  })
})

test('never learn a later match after a differing first lookup or an unsafe operation', () => {
  const learning = new ReadLearning(settings)

  rehearse(learning, week(1, { steps: ['calendar', 'tasks'] }))
  rehearse(learning, week(2, { steps: ['tasks', 'calendar'] }))
  expect(learning.proposal(settings, slot(2) + 1000)).toBeUndefined()
  rehearse(learning, week(3, { steps: ['other', 'calendar'] }))
  rehearse(learning, week(4, { steps: ['other', 'calendar'] }))
  expect(learning.proposal(settings, slot(4) + 1000)).toBeUndefined()
  expect(learning.history(settings, slot(4) + 1000)).toEqual([])
})

test('only explicit acceptance for this scope and valid proposal enables a later schedule', () => {
  const { learning, proposal } = observationFixture({ accept: false })
  const now = slot(2) + 1000

  for (const other of [{ owner: 'other' }, { team: 'other' }, { routine: 'other' }]) {
    const foreign = { ...settings, ...other }

    expect(learning.proposal(foreign, now)).toBeUndefined()
    expect(learning.accept(foreign, proposal.id, now)).toBe(false)
    learning.disable(foreign, now)
    learning.forget(foreign, now)
  }
  expect(learning.accept(settings, proposal.id + 1, now)).toBe(false)
  expect(learning.accept(settings, proposal.id, now)).toBe(true)
  expect(
    rehearse(learning, week(3, { fire: { ...week(3).fire, kind: 'event' } })).queries.early,
  ).toBe(0)
  expect(rehearse(learning, week(3, { skip: true })).queries).toEqual({ early: 0, ordinary: 0 })
  expect(rehearse(learning, week(3)).queries).toEqual({ early: 2, ordinary: 0 })
  expect(rehearse(learning, week(3)).queries.early).toBe(0)
})

test('discard learned configuration on account, permission, source, instruction, schedule or time zone changes', () => {
  const changes = [
    'account',
    'authorization',
    'source',
    'instruction',
    'schedule',
    'timeZone',
  ] as const

  for (const field of changes) {
    const { learning, proposal } = observationFixture({ accept: true })
    const changed = { ...settings, [field]: 'changed' }

    expect(rehearse(learning, week(3, { settings: changed })).queries.early).toBe(0)
    expect(learning.history(changed, slot(3) + 1000)).toContainEqual({
      at: slot(3),
      status: 'discarded',
      reason: field,
    })
    expect(learning.accept(changed, proposal.id, slot(3) + 1000)).toBe(false)
  }
})

test('time limits invalidate old observations, offers, consent and history', () => {
  const stale = new ReadLearning(settings)

  rehearse(stale, week(1))
  rehearse(stale, week(4))
  expect(stale.proposal(settings, slot(4) + 1000)).toBeUndefined()

  const accepted = observationFixture({ accept: true }).learning

  expect(rehearse(accepted, week(5)).queries.early).toBe(0)
  expect(accepted.history(settings, slot(5) + 1000)).toContainEqual({
    at: slot(5),
    status: 'discarded',
    reason: 'expired',
  })
  expect(accepted.history(settings, slot(10))).toEqual([])
})

test('a skipped fire can invalidate consent through metadata alone', () => {
  const { learning } = observationFixture({ accept: true })
  const changed = { ...settings, authorization: 'revoked' }

  expect(rehearse(learning, week(3, { settings: changed, skip: true })).queries).toEqual({
    early: 0,
    ordinary: 0,
  })
  expect(learning.history(changed, slot(3) + 1000)).toContainEqual({
    at: slot(3),
    status: 'discarded',
    reason: 'authorization',
  })
  expect(rehearse(learning, week(4)).queries.early).toBe(0)
})

test('when access changes without a new stamp, restoring access still requires a new consent', () => {
  const beforeFire = observationFixture({ accept: true }).learning

  expect(rehearse(beforeFire, week(3, { allowed: ['calendar'] })).queries).toEqual({
    early: 0,
    ordinary: 1,
  })
  expect(rehearse(beforeFire, week(4)).queries.early).toBe(0)

  const duringRead = observationFixture({ accept: true }).learning
  const result = rehearse(
    duringRead,
    week(3, { changeAfterRead: { lookup: 'calendar', settings, allowed: ['calendar'] } }),
  )

  expect(result.queries).toEqual({ early: 1, ordinary: 1 })
  expect(result.missing).toEqual(['tasks'])
  expect(rehearse(duringRead, week(4)).queries.early).toBe(0)
})

test('discard a result on permission loss before use and do not start the next read', () => {
  const { learning } = observationFixture({ accept: true })
  const changed = { ...settings, authorization: 'revoked-during-read' }
  const result = rehearse(
    learning,
    week(3, { changeAfterRead: { lookup: 'calendar', settings: changed, allowed: [] } }),
  )

  expect(result.queries).toEqual({ early: 1, ordinary: 0 })
  expect(result.answer).toEqual({})
  expect(result.firstUsefulMs).toBeNull()
  expect(learning.history(changed, slot(3) + 1000)).toContainEqual({
    at: slot(3) + 18,
    slot: slot(3),
    lookup: 'calendar',
    status: 'discarded',
    reason: 'access-changed',
  })
})

test('fallback does not repeat a successful read when another fails once', () => {
  const { learning } = observationFixture({ accept: true })
  const result = rehearse(learning, week(3, { transientFailure: 'tasks' }))

  expect(result.queries).toEqual({ early: 2, ordinary: 1 })
  expect(result.errors).toBe(1)
  expect(result.missing).toEqual([])
  expect(result.answer).toEqual(week(3).data)
  expect(learning.history(settings, slot(3) + 1000)).toContainEqual({
    at: slot(3) + 36,
    slot: slot(3),
    lookup: 'tasks',
    status: 'discarded',
    reason: 'source-unavailable',
  })
})

test('do not use speculative results outside the actual requests', () => {
  const { learning } = observationFixture({ accept: true })

  expect(rehearse(learning, week(3, { steps: ['tasks'] })).answer).toEqual({
    tasks: week(3).data.tasks,
  })
  expect(learning.history(settings, slot(3) + 1000)).toContainEqual({
    at: slot(3) + 36,
    slot: slot(3),
    lookup: 'calendar',
    status: 'discarded',
    reason: 'not-requested',
  })
  expect(rehearse(learning, week(4)).queries.early).toBe(0)
})

test('disabling leaves the original run and notices intact and forgetting deletes the history', () => {
  const { learning } = observationFixture({ accept: true })

  rehearse(learning, week(3))
  learning.disable(settings, slot(4))
  const scenario = week(4, { notify: false })
  const original = rehearse(new ReadLearning(settings), scenario)

  expect(rehearse(learning, scenario)).toEqual(original)
  expect(learning.history(settings, slot(4) + 1000)).toContainEqual({
    at: slot(4),
    status: 'discarded',
    reason: 'disabled',
  })
  learning.forget(settings, slot(4) + 1000)
  expect(learning.history(settings, slot(4) + 1000)).toEqual([])
  expect(learning.proposal(settings, slot(4) + 1000)).toBeUndefined()
  rehearse(learning, week(5))
  rehearse(learning, week(6))
  expect(learning.proposal(settings, slot(6) + 1000)).toBeUndefined()
})

test('paired four-week exercise measures timing, extra calls, costs, errors and usefulness', () => {
  const proof = runSimulation()
  const [third, fourth] = proof.weeks

  expect(proof.observation.reports.map((entry) => entry.queries.early)).toEqual([0, 0])
  expect(proof.observation.proposal.lookups).toEqual(['calendar', 'tasks'])
  expect(third).toMatchObject({
    sameAnswer: true,
    latencyDeltaMs: 6,
    extraQueries: 0,
    avoidedCalls: 0,
    enabled: { answer: week(3).data, firstUsefulMs: 156, costUnits: 12, errors: 0 },
    disabled: { firstUsefulMs: 150, costUnits: 12, errors: 0 },
  })
  expect(fourth).toMatchObject({
    sameAnswer: true,
    latencyDeltaMs: 0,
    enabled: { queries: { early: 0 } },
  })
  expect(proof.replays.withStartup).toMatchObject({ extraQueries: 0, latencyDeltaMs: -30 })
  expect(proof.replays.timeZoneChanged).toMatchObject({ enabled: { queries: { early: 0 } } })
  expect(proof.replays.permissionRevoked).toMatchObject({
    enabled: { queries: { early: 0, ordinary: 1 }, missing: ['tasks'] },
  })
  expect(proof.replays.sourceUnavailable).toMatchObject({
    extraQueries: 1,
    enabled: { costUnits: 13, errors: 2, missing: ['tasks'] },
  })
  expect(proof.replays.longWait).toMatchObject({
    sameAnswer: true,
    extraQueries: 2,
    enabled: { queries: { early: 2, ordinary: 2 }, costUnits: 14 },
  })
  expect(
    proof.replays.longWait?.history.filter((event) => event.status === 'discarded'),
  ).toHaveLength(2)
  expect(proof.replays.skipped).toMatchObject({
    enabled: { firstUsefulMs: null, queries: { early: 0, ordinary: 0 }, costUnits: 0 },
  })
  expect(proof.disabled.restored.enabled).toEqual(proof.disabled.restored.disabled)
  expect(proof.disabled.historyAfterForget).toEqual([])
  expect(proof.decision).toBe('off')
})
