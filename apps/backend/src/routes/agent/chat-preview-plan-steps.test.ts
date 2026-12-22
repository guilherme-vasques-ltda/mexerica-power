// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { isPlanStep, ranToolCount } from './chat-preview-plan'

test('a reported checklist is not a tool the agent ran', () => {
  const steps = [{ toolCallId: 'acp-plan-1' }, { toolCallId: 'call-1' }]

  expect(steps.map(isPlanStep)).toEqual([true, false])
  expect(ranToolCount(steps)).toBe(1)
  expect(ranToolCount([{ toolCallId: 'acp-plan-1' }])).toBe(0)
})
