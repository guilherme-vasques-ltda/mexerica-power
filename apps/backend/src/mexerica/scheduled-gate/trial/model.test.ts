import { expect, test } from 'bun:test'

import { MAX_TRIAL_RUNS, trialCheck, trialFinished, trialReading, trialReport } from './model'

import type { SavingsTrial, TrialRun } from './model'

const at = new Date('2026-12-01T00:00:00.000Z')
const example = (runs: TrialRun[] = []): SavingsTrial => ({
  id: 'pilot',
  revision: 1,
  taskId: 'task',
  startedAt: at,
  runs,
})
const sample = (check: TrialRun['check'], outcome?: TrialRun['outcome']): TrialRun => ({
  at,
  check,
  messageId: check,
  outcome,
})

test('the starting point does not count and only a change to done would wake the Agent', () => {
  expect(trialCheck(example(), true)).toBe('baseline')
  expect(trialCheck({ ...example(), last: { at } }, true)).toBe('baseline')
  expect(trialCheck({ ...example(), last: { at, completed: false } }, true)).toBe('wake')
  expect(trialCheck({ ...example(), last: { at, completed: true } }, true)).toBe('skip')
  expect(trialCheck({ ...example(), last: { at, completed: true } }, false)).toBe('skip')
})

test('a failed read is never taken as nothing changed, and the change it hid is still seen', () => {
  const failed = trialReading({ ...example(), last: { at, completed: false } }, at, undefined)

  expect(failed).toEqual({ check: 'unavailable', last: { at, completed: false } })
  expect(trialReading({ ...example(), last: failed.last }, at, true)).toEqual({
    check: 'wake',
    last: { at, completed: true },
  })
  expect(trialReading(example(), at, undefined)).toEqual({ check: 'unavailable', last: { at } })
})

test('counts only a quiet skip as avoidable and leaves incomplete evidence out', () => {
  const report = trialReport(
    example([
      sample('baseline', 'quiet'),
      sample('skip', 'quiet'),
      sample('wake', 'quiet'),
      sample('skip', 'inconclusive'),
      sample('skip'),
      sample('unavailable', 'news'),
      sample('wake', 'news'),
    ]),
  )

  expect(report).toEqual({
    avoidable: 1,
    comparable: 3,
    excluded: 4,
    matchedNews: 1,
    missed: 0,
    unnecessaryWakes: 1,
    readyToReview: true,
  })
})

test('a missed or unproven notification prevents review', () => {
  expect(trialReport(example([sample('skip', 'quiet')])).readyToReview).toBe(false)
  expect(
    trialReport(example([sample('skip', 'quiet'), sample('wake', 'news'), sample('skip', 'news')])),
  ).toMatchObject({ missed: 1, readyToReview: false })
})

test('the trial stops sampling after twenty runs or thirty days', () => {
  expect(trialFinished(example(), at)).toBe(false)
  expect(
    trialFinished(example(Array.from({ length: MAX_TRIAL_RUNS }, () => sample('skip'))), at),
  ).toBe(true)
  expect(trialFinished(example(), new Date('2026-12-31T00:00:00.000Z'))).toBe(true)
})
