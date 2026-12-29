import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { TrialReport } from './SavingsTrialPanel'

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

const show = (changes: Partial<SavingsTrialReport>) =>
  renderToStaticMarkup(
    <TrialReport report={{ ...baseReport, ...changes }} disabled={false} onReview={() => {}} />,
  )

test('a finished trial with insufficient evidence tells the person how to start over', () => {
  const content = show({})

  expect(content).toContain('The trial ended without enough comparable results.')
  expect(content).toContain('Keep your settings or discard the trial to start over.')
  expect(content).not.toContain('Wait for a matching run')
  expect(content).not.toContain('Fill in check for review')
})

test('a running trial waits for more evidence and a successful trial offers review', () => {
  expect(show({ state: 'running' })).toContain('Wait for a matching run')
  expect(show({ readyToReview: true })).toContain('Fill in check for review')
  expect(show({ missed: 1 })).toContain('The check would have missed a run with news.')
})
