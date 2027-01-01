// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, mock, test } from 'bun:test'

import { backgroundWorkPrompt } from './background-work'

import type { TeamSession } from './team-openab-runtime'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

let workLost: string | null = null

useAgentDb({
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => {
    const pending = workLost

    workLost = null

    return pending
  },
})

let session: TeamSession
const args = {
  message: 'Continue',
  freshSessionMessage: (uncertain?: boolean) => (uncertain ? 'hedged' : 'certain'),
}

beforeEach(() => {
  workLost = null
  session = { teamId: 'team', conversationId: 'conv' } as TeamSession
})

test('an ordinary turn prompts the message itself', async () => {
  expect((await backgroundWorkPrompt(session, args)).message).toBe('Continue')
})

test('a resume that answered the session is gone is stated as fact', async () => {
  workLost = 'session_lost'
  expect((await backgroundWorkPrompt(session, args)).message).toBe('certain')
})

test('giving up without an answer is hedged', async () => {
  workLost = 'unreachable'
  expect((await backgroundWorkPrompt(session, args)).message).toBe('hedged')
})

test('the in-memory flag is consumed alongside the durable mark', async () => {
  session.innerSessionLost = true
  expect((await backgroundWorkPrompt(session, args)).message).toBe('certain')
  expect(session.innerSessionLost).toBe(false)
})

test('the mark is consumed even when nothing renders it', async () => {
  workLost = 'unreachable'
  expect((await backgroundWorkPrompt(session, { message: 'Continue' })).message).toBe('Continue')
  expect(workLost).toBeNull()
})

test('Drive access is checked only on recovery and checked again for each new session', async () => {
  const freshDriveEdit = mock(async (): Promise<string | null> => null).mockResolvedValueOnce(
    'version 2',
  )
  const prompt = async () =>
    (await backgroundWorkPrompt(session, { ...args, freshDriveEdit })).message

  expect(await prompt()).toBe('Continue')
  expect(freshDriveEdit).not.toHaveBeenCalled()
  workLost = 'session_lost'
  expect(await prompt()).toBe('version 2\n\ncertain')
  workLost = 'unreachable'
  expect(await prompt()).toBe('hedged')
  expect(freshDriveEdit).toHaveBeenCalledTimes(2)
})
