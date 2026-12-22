import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

const calls: unknown[][] = []
let answer: () => Promise<unknown> = async () => ({})

mock.module('../../api', () => ({
  api: {
    agentGetConversation: (...args: unknown[]) => {
      calls.push(args)

      return answer()
    },
  },
}))

const { confirmConversationAccess } = await import('./access')

test('a conversation the server returns, in that team, is accessible; the read is the light one', async () => {
  answer = async () => ({ sessionId: 's1', teamId: 'team-a' })
  assert.equal(await confirmConversationAccess('s1', 'team-a'), true)
  assert.deepEqual(calls.at(-1), ['s1', 'team-a', { messages: 'omit', runtimeState: 'omit' }])
})

test('forbidden, gone, an outage or another conversation or team is a no', async () => {
  answer = async () => {
    throw new Error('forbidden')
  }
  assert.equal(await confirmConversationAccess('s1', 'team-a'), false)
  answer = async () => ({ sessionId: 's2', teamId: 'team-a' })
  assert.equal(await confirmConversationAccess('s1', 'team-a'), false)
  answer = async () => ({ sessionId: 's1', teamId: 'team-b' })
  assert.equal(await confirmConversationAccess('s1', 'team-a'), false)
})
