import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-system-sender'
import { registry, sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import { CannotContinueError, continuationOf, isLimitNote, stepsDone, stepsOfNote } from './note'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TeamPreviewClient } from '@/lib/claude-code-preview/team-openab-runtime'

const message = (over: Partial<PendingUserMessage>): PendingUserMessage => ({
  id: 'm1',
  renderedText: 'send the two emails',
  source: 'agent.thread',
  receivedAt: '2026-12-31T00:00:00Z',
  ...over,
})
const sender = (id: string) => systemSender(id, 'x')

test('another agent’s message keeps who sent it, so the answer goes back to them', () => {
  const metadata = { ...sender('bot'), sourceSessionId: 'parent' }
  const next = continuationOf(message({ metadata }), 'Seen.', 'Bash x2')

  expect(next).toMatchObject({ source: 'agent.thread', metadata, id: 'm1-after-limit-1' })
  expect(next.renderedText).not.toContain('send the two emails')
  expect(stepsOfNote(next.renderedText)).toBe('Bash x2')
  expect(continuationOf(next, 'Seen.', '').id).toBe('m1-after-limit-2')
})

test('a group post becomes a note that answers in the same chat, as its posts are read already', () => {
  const next = continuationOf(
    message({ source: 'agent.resource', metadata: sender('channel:room') }),
    'Seen.',
    '',
  )

  expect(next).toMatchObject({
    source: 'agent.resource',
    speaksIn: 'room',
    metadata: { sender: { id: 'mexerica:usage-limit' } },
  })
  expect(next.renderedText).toContain('You were answering in the chat room')
})

test('an answer the agent already acted on is not given to it again', () => {
  const answers = { id: 'question' } as PendingUserMessage['answers']
  const next = continuationOf(message({ answers, answerSessionId: 's' }), 'Seen.', '')

  expect(next.answers).toBeUndefined()
  expect(next.answerSessionId).toBeUndefined()
})

test('only tool names are told, never what looks like a secret', () => {
  expect(
    stepsDone([
      { toolName: 'Bash' },
      { toolName: 'Bash' },
      { toolName: 'sk-live-0123456789' },
      { toolName: 'rm -rf /home/person' },
    ]),
  ).toBe('Bash x2, +2')
  expect(stepsDone([{ toolName: 'Write file' }])).toBe('1')
  expect(isLimitNote('m1')).toBe(false)
})

const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'x', provider: 'pi' as const }
const noop = () => {}
let sends = 0
let lost: 'session_lost' | 'unreachable' | null = null
const marked: unknown[] = []
const client = {
  loadSession: async () => ({ alive: true }),
  prompt: async () => {
    sends++

    return { stopReason: 'end_turn' }
  },
  cancel: noop,
  onSessionUpdate: () => noop,
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient
let acquire: ReturnType<typeof spyOn>

useAgentDb({
  getConversationPreviewAttachment: async () => ({
    openabSessionId: 'session',
    runtimeUrl: endpoint.url,
  }),
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => lost,
  markConversationWorkLost: async (...args: unknown[]) => {
    marked.push(args.at(-1))
  },
  isTurnRevoked: async () => false,
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useSessionExecutionState({
  probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
})
beforeEach(() => {
  sends = 0
  marked.splice(0)
  sessionsByConversation.set('team:conversation', {
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    openabSessionId: 'session',
    endpoint,
    client,
    mcpServers: [],
    contextDeliveredAt: Date.now(),
  })
  acquire = spyOn(registry, 'acquire').mockResolvedValue(client)
})
afterEach(() => {
  acquire.mockRestore()
  sessionsByConversation.delete('team:conversation')
})

const goOn = () => {
  const text = continuationOf(message({}), 'Seen.', 'send_email x1').renderedText

  return runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: '',
    text,
    continuesCutTurn: true,
    freshSessionMessage: () => 'the whole history',
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: noop,
  })
}

test('the agent is asked to go on only by the session that ran the turn', async () => {
  lost = null
  await goOn()
  expect(sends).toBe(1)

  lost = 'session_lost'
  sends = 0
  const error = await goOn().catch((failure: unknown) => failure)

  expect(error).toBeInstanceOf(CannotContinueError)
  expect((error as Error).message).toContain('Steps already run: send_email x1.')
  expect(sends).toBe(0)
  // The next message still carries the history.
  expect(marked).toEqual(['session_lost'])
})
