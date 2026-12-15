import { expect, test } from 'bun:test'

import { parseTriggerPolicy, triggerExecutionPolicy } from './trigger-policy'

test('old triggers queue with their normal permissions', () => {
  expect(triggerExecutionPolicy({})).toEqual({ overlapPolicy: 'queue', readOnly: false })
})

test('the two policies are independent and explicit false is preserved', () => {
  expect(parseTriggerPolicy({ overlapPolicy: 'skip', readOnly: false, name: 'silent' })).toEqual({
    overlapPolicy: 'skip',
    readOnly: false,
  })
})

test.each([
  { overlapPolicy: 'drop' },
  { overlapPolicy: null },
  { overlapPolicy: [] },
  { readOnly: 'true' },
  { readOnly: 1 },
  { readOnly: null },
  { readOnly: [] },
])('rejects malformed policy properties %j', (input) => {
  expect(() => parseTriggerPolicy(input)).toThrow()
})
