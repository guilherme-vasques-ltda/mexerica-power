import assert from 'node:assert/strict'
import { test } from 'node:test'

import { stepLabel, summaryLabel } from './labels.ts'
import { planProgress } from './plan.ts'

const progress = (...statuses: string[]) =>
  planProgress(
    statuses.map((status, i) => ({
      text: `Passo ${String(i + 1)}`,
      status: status as 'pending' | 'in_progress' | 'completed',
    })),
  )

test('the strip says where the bot is and what comes next', () => {
  assert.equal(
    stepLabel(progress('completed', 'in_progress', 'pending')),
    'Step 2 of 3 · Next: Passo 3',
  )
  assert.equal(stepLabel(progress('completed', 'in_progress')), 'Step 2 of 2')
  assert.equal(stepLabel(progress('completed', 'completed')), 'All steps done')
})

test('the summary tells planned, partly done and done apart, with a form for one step', () => {
  assert.equal(summaryLabel(progress('pending', 'pending', 'pending')), '3 steps planned')
  assert.equal(summaryLabel(progress('pending')), '1 step planned')
  assert.equal(summaryLabel(progress('completed', 'pending', 'pending')), '1 of 3 steps done')
  assert.equal(summaryLabel(progress('completed', 'completed')), '2 steps done')
  assert.equal(summaryLabel(progress('completed')), '1 step done')
})
