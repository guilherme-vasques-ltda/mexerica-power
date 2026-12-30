// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { automationDraftFromAnswer } from './suggestion'

test('a partial draft can give Friday and conditional instructions without choosing a destination', () => {
  const proposed = { days: [5], instructions: 'Notify only if there are overdue orders.' }

  expect(automationDraftFromAnswer(JSON.stringify(proposed))).toEqual(proposed)
})

test.each([
  '{"hour":26,"minute":0}',
  '{"hour":1}',
  '{"days":[7]}',
  '{"enabled":true}',
  '{"sessionId":"other"}',
  '{}',
  'not JSON',
])('rejects an unusable draft %s', (answer) => {
  expect(automationDraftFromAnswer(answer)).toBeNull()
})
