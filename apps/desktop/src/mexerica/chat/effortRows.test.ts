import assert from 'node:assert/strict'
import test from 'node:test'

import { effortRows } from './effortRows.ts'

import type { SessionConfigOption } from '../../api/session-config-types'

const effort = (
  currentValue: string,
  values: string[],
  fallback?: string,
): SessionConfigOption => ({
  id: 'effort',
  name: 'Effort',
  kind: 'effort',
  currentValue,
  options: [
    ...(fallback ? [{ value: 'default', name: 'Default', description: fallback }] : []),
    ...values.map((value) => ({ value, name: value })),
  ],
})

test('the levels read lowest first, the running one checked and the default marked', () => {
  const rows = effortRows(
    effort('medium', ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'], 'high'),
  )

  assert.deepEqual(
    rows.map((row) => [row.value, row.label, row.current, row.isDefault]),
    [
      ['minimal', 'Minimal', false, false],
      ['low', 'Low', false, false],
      ['medium', 'Medium', true, false],
      ['high', 'High', false, true],
      ['xhigh', 'Extra High', false, false],
      ['max', 'Max', false, false],
    ],
  )
})

test('a model running on its default checks the level the default names', () => {
  const rows = effortRows(effort('default', ['low', 'medium', 'high'], 'high'))

  assert.deepEqual(
    rows.filter((row) => row.current).map((row) => row.value),
    ['high'],
  )
})

test('only the levels the model offers, in its order flipped when it lists high first', () => {
  assert.deepEqual(
    effortRows(effort('low', ['xhigh', 'high', 'low'])).map((row) => row.value),
    ['low', 'high', 'xhigh'],
  )
  assert.deepEqual(effortRows(undefined), [])
})
