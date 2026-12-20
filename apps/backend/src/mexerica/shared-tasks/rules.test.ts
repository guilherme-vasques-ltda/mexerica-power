import { expect, test } from 'bun:test'

import { nextStatus } from './rules'

test('only the assignee starts or completes and only the sender cancels', () => {
  expect(nextStatus('todo', 'received', 'start')).toBe('doing')
  expect(nextStatus('todo', 'received', 'complete')).toBe('done')
  expect(nextStatus('doing', 'received', 'complete')).toBe('done')
  expect(nextStatus('todo', 'sent', 'start')).toBeNull()
  expect(nextStatus('doing', 'sent', 'complete')).toBeNull()
  expect(nextStatus('todo', 'sent', 'cancel')).toBe('cancelled')
  expect(nextStatus('doing', 'sent', 'cancel')).toBe('cancelled')
  expect(nextStatus('doing', 'received', 'cancel')).toBeNull()
})

test('editing is limited to the sender before work starts; terminal states are final', () => {
  expect(nextStatus('todo', 'sent', 'edit')).toBe('todo')
  expect(nextStatus('todo', 'received', 'edit')).toBeNull()
  expect(nextStatus('doing', 'sent', 'edit')).toBeNull()
  for (const status of ['done', 'cancelled'] as const) {
    for (const side of ['received', 'sent'] as const) {
      for (const action of ['start', 'complete', 'cancel', 'edit'] as const) {
        expect(nextStatus(status, side, action)).toBeNull()
      }
    }
  }
})
