import { expect, test } from 'bun:test'

import { adoptionNudge, automaticFollowupStop, todoStatus } from './policy'

test('reminds exactly on the third call, and only once until a list is opened', () => {
  let state = { calls: 0, reminded: false }
  const reminders = [false, false, false, false, true, true, false, false, false].map((open) => {
    const next = adoptionNudge(state, open)

    state = next

    return next.remind
  })

  expect(reminders).toEqual([false, false, true, false, false, false, false, false, true])
})

test('allows a first empty follow-up but never a third, and login takes precedence', () => {
  expect(automaticFollowupStop(false, 0)).toBeUndefined()
  expect(automaticFollowupStop(false, 1)).toBeUndefined()
  expect(automaticFollowupStop(false, 2)).toBe('no_tool_progress')
  expect(automaticFollowupStop(true, 0)).toBe('requires_user_auth')
  expect(automaticFollowupStop(true, 2)).toBe('requires_user_auth')
})

test('legacy completion remains authoritative across versions', () => {
  expect(todoStatus({})).toBe('pending')
  expect(todoStatus({ status: 'requires_user_auth', doneAt: new Date() })).toBe('done')
  expect(todoStatus({ doneAt: new Date() })).toBe('done')
  expect(todoStatus({ status: 'in_progress' })).toBe('in_progress')
})
