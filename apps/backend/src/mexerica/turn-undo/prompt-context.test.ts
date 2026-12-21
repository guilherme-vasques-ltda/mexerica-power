import { describe, expect, test } from 'bun:test'

import { mexericaPromptContext } from './prompt-context'

const args = {
  teamId: 'team-1',
  conversationId: 'conversation-1',
  undoKey: 'request-1',
  userId: 'sender',
  conversationOwnerUserId: 'user-1',
}
const session = { teamId: 'team-1', conversationId: 'conversation-1' }

describe('mexericaPromptContext', () => {
  test('names the round, binds the execution and registers the watchdog', () => {
    const context = mexericaPromptContext({ ...args, executionId: 'exec-1' }, session)

    expect(context.executionId).toBe('exec-1')
    expect(context.turn).toEqual({
      teamId: 'team-1',
      sessionId: 'conversation-1',
      turnKey: 'request-1',
      owner: 'user-1',
    })
    expect(typeof context.onWatchdog).toBe('function')
  })

  test('leaves the execution out when the turn has none', () => {
    expect(Object.hasOwn(mexericaPromptContext(args, session), 'executionId')).toBe(false)
  })
})
