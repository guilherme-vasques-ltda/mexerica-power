import { test, expect } from 'bun:test'

import { redactedPromptUpdates } from './redacted-prompt-updates'

test('empty text does not confirm recovery and the first real output confirms it once', () => {
  let replies = 0
  const stream = redactedPromptUpdates(
    () => {},
    undefined,
    undefined,
    () => {
      replies++
    },
  )

  stream.onTextDelta('')
  stream.onTextDelta('  ')
  expect(replies).toBe(0)
  stream.onTextDelta('answer')
  stream.onTextDelta('more')
  expect(replies).toBe(1)
})
