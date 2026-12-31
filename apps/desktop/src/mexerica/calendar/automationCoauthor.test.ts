// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyAutomationSuggestion, editedSuggestionFields } from './automationCoauthor.ts'

const draft = {
  name: 'Late orders',
  instructions: 'Check orders',
  expression: '0 9 * * 1',
  sessionId: 'orders',
  zone: 'America/Sao_Paulo',
}

test('a Friday suggestion keeps the time and destination the user chose', () => {
  const fields = new Set(editedSuggestionFields(draft, { expression: '30 8 * * 1' }))
  const { next, filled } = applyAutomationSuggestion(
    { ...draft, expression: '30 8 * * 1' },
    { days: [5], hour: 12, minute: 0, instructions: 'Notify me only when orders are late.' },
    fields,
  )

  assert.equal(next.expression, '30 8 * * 5')
  assert.equal(next.sessionId, draft.sessionId)
  assert.equal(next.zone, draft.zone)
  assert.match(next.instructions, /only when orders are late/u)
  assert.deepEqual(filled, ['instructions', 'days'])
})

test('an incomplete answer leaves human fields and a custom calendar expression in place', () => {
  const next = { ...draft, expression: '0 9 3 * *' }

  assert.deepEqual(
    applyAutomationSuggestion(next, { days: [0], name: 'Rename' }, new Set(['name'])),
    { next, filled: [] },
  )
})
