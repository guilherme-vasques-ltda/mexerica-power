// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Enter the routes/agent module graph through its barrel first, so the
// constants ↔ run-pump-helpers cycle initializes in production order.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { systemSender } from '@/lib/agent/message-system-sender'
import { threadReportNoticeId } from '@/lib/agent/thread-report-notice'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useTriggerDb } from '@/lib/test/doubles/trigger-db'

import type { PreviewChatTurnArgs } from './chat-preview-turn'

let written: Record<string, unknown>[] = []
let cleared: string[] = []
let resolved: string[][] = []
let writeFails = false
let clearFails = false
const scopedTrigger = new ObjectId()

useTriggerDb({
  agentTriggers: () =>
    ({
      findOne: async ({ _id }: { _id: ObjectId }) =>
        _id.equals(scopedTrigger)
          ? {
              packageConnections: ['gmail'],
              targetSessionId: 'session',
              teamId: 'team',
              userId: 'owner',
            }
          : null,
    }) as never,
})

useAgentDb({
  setConversationPreviewContext: async (_sessionId, _teamId, context) => {
    if (writeFails) throw new Error('mongo unavailable')
    written.push(context)
  },
  clearConversationPreviewLocalTools: async (sessionId) => {
    if (clearFails) throw new Error('still unavailable')
    cleared.push(sessionId)
  },
  getConversationBySessionId: async () => ({ userId: 'u1', inputRequests: [{ id: 'nuphos-q1' }] }),
  resolveInputRequest: async (sessionId, userId, toolCallId) => {
    resolved.push([sessionId, userId, toolCallId])

    return true
  },
})

const { persistPreviewTurnContext, preparePreviewTurn } = await import('./chat-preview-prepare')
const { createAgentRun } = await import('./run-registry')

const turn = (localToolsEnabled: boolean, humanTurn = false, decisionReplyTo?: string) =>
  ({
    humanTurn,
    decisionReplyTo,
    sessionId: 'conv-1',
    teamId: 'team-1',
    userId: 'u1',
    origin: 'user',
    localToolsEnabled,
    messages: [],
    run: {},
  }) as unknown as PreviewChatTurnArgs

test('a scheduler stamp belongs to its trigger turn only', async () => {
  const args = { ...turn(false), scheduledTriggerId: 'schedule' }

  await persistPreviewTurnContext({ ...args, origin: 'trigger' }, 'a')
  await persistPreviewTurnContext(args, 'b')
  expect(written).toEqual([
    {
      activeTurnKey: 'a',
      activeTurnOrigin: 'trigger',
      activeTurnUserId: 'u1',
      activeScheduledTriggerId: 'schedule',
    },
    { activeTurnKey: 'b', activeTurnOrigin: 'user', activeTurnUserId: 'u1' },
  ])
})

test('a reconnect prompt cannot acquire package connections that appeared after admission', async () => {
  const args: PreviewChatTurnArgs = {
    sessionId: 'session',
    teamId: 'team',
    userId: 'owner',
    run: createAgentRun('owner', 'session', 'test-stream'),
    origin: 'trigger',
    automationId: scopedTrigger.toHexString(),
    messages: [],
    firstMessage: '',
    locale: 'en',
    endpoint: { provider: 'claude-code', url: 'https://runtime.example.test', authKey: '' },
    routineRecovery: { runtimeId: 'test-runtime', accountKey: 'test-account' },
  }

  await expect(preparePreviewTurn(args, 'test-turn')).rejects.toMatchObject({
    status: 409,
    code: 'routine_reconnect_closed',
  })
  expect(written).toEqual([])
})

beforeEach(() => {
  written = []
  cleared = []
  resolved = []
  writeFails = false
  clearFails = false
})

test('a phone turn stores that it draws the secure input card, and no Desktop-tool capability', async () => {
  await persistPreviewTurnContext({ ...turn(false), secretCardEnabled: true }, 'req-1')

  expect(written).toEqual([
    { activeTurnKey: 'req-1', activeTurnOrigin: 'user', activeTurnUserId: 'u1', secretCard: true },
  ])
})

test('a capable turn stores the Desktop-tool capability', async () => {
  await persistPreviewTurnContext(turn(true), 'req-1')

  expect(written).toEqual([
    { activeTurnKey: 'req-1', activeTurnOrigin: 'user', activeTurnUserId: 'u1', localTools: true },
  ])
  expect(cleared).toEqual([])
})

test('a failed context write revokes the capability instead of leaving a stale one', async () => {
  writeFails = true
  // An earlier Desktop turn's `localTools: true` must not survive into a turn
  // whose client runs no local tools.
  await persistPreviewTurnContext(turn(false), 'req-2')

  expect(cleared).toEqual(['conv-1'])
})

test('an incapable turn stops rather than inherit a capability it cannot revoke', async () => {
  writeFails = true
  clearFails = true
  // Both writes failed, so an earlier Desktop turn's `localTools: true` is
  // still readable. The turn must not run on it.
  await expect(persistPreviewTurnContext(turn(false), 'req-3')).rejects.toThrow('still unavailable')
})

test('a capable turn rides out a total write failure', async () => {
  writeFails = true
  clearFails = true
  // A stale `true` is what this turn would have written anyway, so there is
  // nothing to fail closed on.
  expect(await persistPreviewTurnContext(turn(true), 'req-4')).toBeUndefined()
  expect(cleared).toEqual([])
})

test('a human message from any client that names no question resolves nothing', async () => {
  // iOS, the CLI and older clients included: questions stay open until named by id.
  await persistPreviewTurnContext(turn(true, true), 'req-5')
  await persistPreviewTurnContext(turn(false, true), 'req-7')

  expect(resolved).toEqual([])
})

test('an agent-thread or resource turn leaves the decision waiting for the person', async () => {
  // Only a person can answer: a manager's relay or a webhook is not the reply.
  await persistPreviewTurnContext(turn(true, false), 'req-6')

  expect(resolved).toEqual([])
})

test('only a single internal report notice stamps a child for the active turn', async () => {
  const base = turn(false)
  const notice = {
    role: 'user' as const,
    id: threadReportNoticeId('child', 'opening-message'),
    metadata: systemSender('nuphos', 'Nuphos', '/teams/team-1/agent/child'),
    parts: [],
  }
  const args: PreviewChatTurnArgs = {
    ...base,
    origin: 'trigger',
    turnSource: 'agent.resource',
    run: { ...base.run, streamId: 'stream' },
    messages: [notice],
  }

  await persistPreviewTurnContext(args, 'report')
  await persistPreviewTurnContext(
    { ...args, messages: [{ ...notice, id: 'generic-event' }] },
    'event',
  )
  await persistPreviewTurnContext({ ...args, run: { ...args.run, channelIds: ['group'] } }, 'group')
  await persistPreviewTurnContext({ ...args, scheduledTriggerId: 'schedule' }, 'schedule')
  expect(written.map(({ threadReportRead }) => threadReportRead)).toEqual([
    { streamId: 'stream', childSessionId: 'child' },
    undefined,
    undefined,
    undefined,
  ])
})

test('an explicit reply resolves the question it names when its turn is admitted', async () => {
  await persistPreviewTurnContext(turn(true, true, 'nuphos-q1'), 'req-9')

  // On the conversation owner's record, and only that question: others stay open.
  expect(resolved).toEqual([['conv-1', 'u1', 'nuphos-q1']])
})

test('a turn that is not a person speaking resolves nothing, even naming a question', async () => {
  await persistPreviewTurnContext(turn(true, false, 'nuphos-q1'), 'req-10')

  expect(resolved).toEqual([])
})

test('only an authenticated owner post grants a direct request id', async () => {
  const args: PreviewChatTurnArgs = {
    ...turn(false, true),
    actorUserId: 'u1',
    messages: [{ role: 'user', id: 'my-post', parts: [] }],
  }

  await persistPreviewTurnContext(args, 'cli')
  await persistPreviewTurnContext({ ...args, signedIn: false }, 'bot')
  await persistPreviewTurnContext({ ...args, signedIn: true, actorUserId: 'other' }, 'other')
  await persistPreviewTurnContext({ ...args, signedIn: true }, 'owner')
  expect(written.map((context) => context.ownerRequestId)).toEqual([
    undefined,
    undefined,
    undefined,
    'my-post',
  ])
})
