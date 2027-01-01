// An MCP prompt that waited in the queue and will not run is kept, with a failed turn that says why.
import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import type { TurnRunner } from '@/lib/agent/turn-runner'

const OWNER = 'owner'
const SESSION = 'unrun-ask'
const conversation = {
  sessionId: SESSION,
  userId: OWNER,
  teamId: 'team',
  firstMessage: 'Start',
  claudeCodePreview: {},
} as never
const stored: { messageId: string; role: string; index: number }[] = []
let said: string[] = []
let detached = false
let overLimit = false
const store = (messageId: string, role: string) =>
  stored.push({ messageId, role, index: stored.length })

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useDb({ db: (() => ({ collection: () => ({ findOne: async () => null }) })) as never })
useIdentity({ signNuphosToken: () => 'test-token' })
useBoxWake({
  wakeOfflineBox: async () => {
    if (overLimit) throw new AppError(409, 'box_vcpu_limit', 'Your plan has no vCPU left.')

    return false
  },
})
useSessionExecutionState({
  conversationExecutionState: async () =>
    detached
      ? { state: 'disconnected' }
      : { schemaVersion: 2, state: 'idle', actions: { send: true } },
})
useAgentDb({
  agentMessages: () => ({
    findOne: async (query: { messageId?: string; role?: string; index?: { $gt: number } }) =>
      stored.find((entry) =>
        query.messageId
          ? entry.messageId === query.messageId
          : entry.role === query.role && entry.index > (query.index?.$gt ?? -1),
      ) ?? null,
    find: () => ({ toArray: async () => [] }),
  }),
  getConversationBySessionId: async () => conversation,
  getConversationWithMessages: async () => ({ conversation, messages: [] }) as never,
  appendConversationMessages: (async (args: {
    messages: { id: string; role: string; parts: { message?: string }[] }[]
  }) => {
    const added = args.messages.filter(({ id }) => !stored.some((s) => s.messageId === id))

    for (const { id, role } of added) store(id, role)
    said.push(...added.flatMap(({ parts }) => parts[0]?.message ?? []))
  }) as never,
})

const run = (runAgentForTrigger?: TurnRunner['runAgentForTrigger']) =>
  installTurnRunner({
    hasActiveAgentRunForSession: async () => false,
    claimAgentRunForSession: async () => () => {},
    ...(runAgentForTrigger ? { runAgentForTrigger } : {}),
  })
const ask = (offlineSince?: string) =>
  enqueuePendingUserMessage(OWNER, SESSION, {
    ...buildPendingUserMessage({ renderedText: 'a', source: 'mcp', actorUserId: OWNER }),
    ...(offlineSince ? { offlineSince } : {}),
  })
const LONG_AGO = new Date(0).toISOString()

beforeEach(() => {
  stored.length = 0
  said = []
  detached = false
  overLimit = false
})
afterEach(async () => {
  resetTurnRunner()
  await clearPendingUserMessages(OWNER, SESSION)
})

test('one whose computer stays gone past the grace is kept, with why', async () => {
  detached = true
  run()
  await ask(LONG_AGO)
  await startQueuedTurn(OWNER, SESSION)

  expect(await listPendingUserMessages(OWNER, SESSION)).toEqual([])
  expect(stored.map(({ role }) => role)).toEqual(['user', 'assistant'])
  expect(said).toEqual([
    'This request was not sent: the computer running this agent did not reconnect.',
  ])
})

test('one whose Box the plan will not start is kept, with why', async () => {
  overLimit = true
  run()
  await ask()
  await startQueuedTurn(OWNER, SESSION)

  expect(said).toEqual([expect.stringContaining('Your plan has no vCPU left.')])
})

test('one whose turn fails before it is stored is kept, with why', async () => {
  run(async () => {
    throw new AppError(409, 'runtime_unavailable', 'This runtime was removed.')
  })
  await ask()

  await expect(startQueuedTurn(OWNER, SESSION)).rejects.toThrow('was removed')
  expect(stored.map(({ role }) => role)).toEqual(['user', 'assistant'])
  expect(said).toEqual([expect.stringContaining('This runtime was removed.')])
})

test.each([
  ['only the failed turn', false, 1],
  ['nothing', true, 0],
])('one already stored gets %s', async (_what, recorded, times) => {
  run(async ({ messages }) => {
    store(messages.at(-1)!.id, 'user')
    if (recorded) store('interrupted-reply', 'assistant')
    throw new AppError(409, 'runtime_offline', 'Cannot connect.')
  })
  await ask(LONG_AGO)

  await expect(startQueuedTurn(OWNER, SESSION)).rejects.toThrow('Cannot connect')
  expect(stored).toHaveLength(2)
  expect(said).toHaveLength(times)
})
