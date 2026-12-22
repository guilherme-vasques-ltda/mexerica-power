import { expect, test } from 'bun:test'

import { createWorkSteps } from './steps'

import type { PlanEntryStatus } from '@/lib/claude-code-preview/plan-update'

const entries = (...rows: [string, PlanEntryStatus][]) =>
  rows.map(([content, status]) => ({ content, status }))

test('a step keeps the first call made while it was in progress, across later lists', () => {
  const steps = createWorkSteps()

  steps.report(entries(['Read', 'in_progress'], ['Write', 'pending']))
  expect(steps.call('call-1')).toBe(true)
  expect(steps.call('call-2')).toBe(false)
  steps.report(entries(['Read', 'completed'], ['Write', 'in_progress']))
  steps.call('call-3')

  expect(steps.list()).toEqual([
    { content: 'Read', status: 'completed', callId: 'call-1' },
    { content: 'Write', status: 'in_progress', callId: 'call-3' },
  ])
})

test('a call made with no step in progress belongs to none', () => {
  const steps = createWorkSteps()

  expect(steps.call('early')).toBe(false)
  steps.report(entries(['Read', 'pending']))
  expect(steps.call('call-1')).toBe(false)
  expect(steps.report(entries(['Read', 'completed']))).toEqual(entries(['Read', 'completed']))
})

test('steps worked on together share the call, and equal words stay two steps', () => {
  const steps = createWorkSteps()

  steps.report(entries(['Check', 'completed'], ['Check', 'in_progress'], ['Send', 'in_progress']))
  steps.call('call-1')

  expect(steps.list().map((step) => step.callId)).toEqual([undefined, 'call-1', 'call-1'])
})

test('a reworded step does not inherit what was seen of the old one', () => {
  const steps = createWorkSteps()

  steps.report(entries(['Read the file', 'in_progress']))
  steps.call('call-1')

  expect(steps.report(entries(['Read both files', 'in_progress']))).toEqual(
    entries(['Read both files', 'in_progress']),
  )
})
