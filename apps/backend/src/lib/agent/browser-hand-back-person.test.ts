// The turn a browser hand-back starts runs as the person who handed it back, at once or from
// the queue, and only while they may still reply.
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { wakeOnHandBack } from './browser-hand-back'
import { runTurn } from './conversation-turn'
import { isTeammateNotice } from './pending-message-types'
import { queueHead } from './pending-queue'
import { installTurnRunner, resetTurnRunner } from './turn-runner'

import type { AgentConversation } from './db'
import type { PendingUserMessage } from './pending-message-types'
import type { TurnRunner } from './turn-runner'

const conversation = {
  sessionId: 's1',
  userId: 'owner',
  teamId: 'team',
  participantIds: ['teammate'],
  title: 'Task',
  firstMessage: 'Task',
  agentRuntime: 'codex',
  runtimeId: 'runtime',
} as unknown as AgentConversation

let mayReply = true
let mode: 'run' | 'queued' = 'run'
const waiting: PendingUserMessage[] = []
const runs: Parameters<TurnRunner['runAgentForTrigger']>[0][] = []
const signed: unknown[] = []

useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'claude-code' }),
})
useConversationComputer({ canReplyIn: async () => mayReply })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  signNuphosToken: (userId) => {
    signed.push(userId)

    return 'test-token'
  },
})
useAgentDb({
  agentMessages: () => ({
    findOne: async () => null,
    find: () => ({ toArray: async () => [] }),
  }),
  getConversationBySessionId: async () => conversation,
  getConversationWithMessages: async () => ({ conversation, messages: [] }),
})

const settle = () => Bun.sleep(10)
const ranAs = () => runs.map((run) => [run.userId, run.conversationOwnerUserId])

beforeEach(() => {
  mayReply = true
  mode = 'run'
  waiting.length = 0
  runs.length = 0
  signed.length = 0
  installTurnRunner({
    claimAgentRunOrEnqueue: async ({ message }) => {
      if (mode === 'run') return { mode: 'run', carried: [], release: () => {} }
      waiting.push(message)

      return { mode: 'queued' }
    },
    runAgentForTrigger: async (args) => {
      runs.push(args)

      return { status: 'completed' }
    },
  })
})
afterEach(resetTurnRunner)

test('a teammate handing the browser back runs as the teammate', async () => {
  await wakeOnHandBack(conversation, 'team', 3, 'teammate')
  await settle()

  expect(ranAs()).toEqual([['teammate', 'owner']])
  expect(signed).toEqual(['teammate'])
})

test('the owner handing the browser back runs as the owner', async () => {
  await wakeOnHandBack(conversation, 'team', 3, 'owner')
  await settle()

  expect(ranAs()).toEqual([['owner', undefined]])
})

test('a hand-back that waits runs alone, still as the teammate', async () => {
  mode = 'queued'
  await wakeOnHandBack(conversation, 'team', 3, 'teammate')
  await wakeOnHandBack(conversation, 'team', 4, 'owner')

  const head = queueHead(waiting, 'owner')

  expect(head).toHaveLength(1)
  expect(isTeammateNotice(head[0]!, 'owner')).toBe(true)
  await runTurn(
    { userId: 'owner', teamId: 'team', targetSessionId: 's1' },
    conversation,
    'agent.resource',
    head,
  )
  expect(ranAs()).toEqual([['teammate', 'owner']])
})

test('a teammate who may no longer reply starts nothing', async () => {
  mayReply = false
  await wakeOnHandBack(conversation, 'team', 3, 'teammate')
  await settle()

  expect(runs).toEqual([])
})
