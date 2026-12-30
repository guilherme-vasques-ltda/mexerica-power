import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { openTaskChoices, parseSavingsTrial } from './savingsTrialClient'
import { TrialReport } from './SavingsTrialPanel'

import type { Item } from '../personal-tasks/contract'
import type { SavingsTrialReport } from './savingsTrialClient'

const baseReport: SavingsTrialReport = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  taskId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  state: 'finished',
  maxRuns: 20,
  runs: [],
  comparable: 0,
  avoidable: 0,
  missed: 0,
  unnecessaryWakes: 0,
  excluded: 0,
  readyToReview: false,
}

const show = (
  changes: Partial<SavingsTrialReport>,
  tasks: { value: string; label: string }[] = [{ value: baseReport.taskId, label: 'Invoice' }],
) =>
  renderToStaticMarkup(
    <TrialReport
      report={{ ...baseReport, ...changes }}
      tasks={tasks}
      disabled={false}
      onReview={() => {}}
    />,
  )

test('a finished trial with insufficient evidence tells the person how to start over', () => {
  const content = show({})

  expect(content).toContain('The trial ended without enough comparable results.')
  expect(content).toContain('Keep your settings or discard the trial to start over.')
  expect(content).not.toContain('Review requires both')
  expect(content).not.toContain('Fill in check for review')
})

test('a running trial waits for more evidence and a successful trial offers review', () => {
  expect(show({ state: 'running' })).toContain('Review requires both')
  expect(show({ readyToReview: true })).toContain('Fill in check for review')
  expect(show({ missed: 1 })).toContain('The check would have missed a run with news.')
})

test('a proven trial never offers a check on the task that is already done', () => {
  const button = /<button[^>]* disabled=""[^>]*>(?:<[^>]*>)*Fill in check for review/u
  const open = show({ readyToReview: true })
  const done = show({ readyToReview: true }, [{ value: 'next', label: 'Next order' }])

  expect(open).not.toContain('This task is already done')
  expect(open).not.toMatch(button)
  expect(done).toContain('This task is already done')
  expect(done).toMatch(button)
  expect(show({ readyToReview: true }, [])).toContain('No open tasks.')
})

test('only a task that can still be done once is offered', () => {
  const item = (id: string, extra: Partial<Item> = {}) =>
    ({ id, title: id, completedAt: null, archivedAt: null, ...extra }) as Item

  expect(
    openTaskChoices([
      item('open'),
      item('done', { completedAt: '2026-12-01T00:00:00.000Z' }),
      item('archived', { archivedAt: '2026-12-01T00:00:00.000Z' }),
      item('weekly', { repeat: { every: 'week', interval: 1 } }),
      item('meeting', { type: 'appointment' }),
    ]),
  ).toEqual([{ value: 'open', label: 'open' }])
})

test('an answer the app cannot read is a failed load, not an empty trial', () => {
  expect(parseSavingsTrial({ eligible: true, trial: null })).toEqual({
    eligible: true,
    trial: null,
  })
  expect(parseSavingsTrial({ eligible: false, trial: { id: 'a', state: 'stopped' } }).trial).toEqual(
    { id: 'a', state: 'stopped' },
  )
  expect(() => parseSavingsTrial(null)).toThrow()
  expect(() => parseSavingsTrial({ eligible: true, trial: { id: 'a', state: 'later' } })).toThrow()
})
