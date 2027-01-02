import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { config } from '@/config'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useRedis } from '@/lib/test/doubles/redis'
import {
  loadIdleCompactionPriorMessages,
  processDueIdleCompactions,
} from '@/mexerica/idle-compaction/service'
import { idleCompactions } from '@/mexerica/idle-compaction/store'
import { TURN_PART } from '@/mexerica/turn-undo/reply-key'
import {
  claimAgentRunForSession,
  claimAgentRunOrEnqueue,
  hasActiveAgentRunForSession,
} from '@/routes/agent/run-registry'
import { runAgentForTrigger } from '@/routes/agent/trigger-run'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { publicSearchNoticeId } from './public-search-notice'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db'
import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const runtimeId = `local_${userId}_fixture_${ENGINE}_connection`
const endpoint = { provider: ENGINE, runtimeId, url: 'ws://engine.invalid', authKey: '' }
const model = 'claude-fixture'
const priorText = 'Prior reply kept in the conversation'
const searchText = 'Query from the failed search'
const fakeReply = 'The runtime answered the next turn'
const sent: Pick<
  PromptTurnArgs,
  'message' | 'text' | 'compaction' | 'publicSearchRevision' | 'undoKey'
>[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({ runtime: ENGINE, runtimeId, endpoint }),
  runClaudeCodePreviewPrompt: async ({
    message,
    text,
    compaction,
    publicSearchRevision,
    undoKey,
    onTextDelta,
  }) => {
    sent.push({ message, text, compaction, publicSearchRevision, undoKey })
    onTextDelta(fakeReply)

    return { stopReason: 'end_turn' }
  },
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('recovery after search preparation fails', () => {
  const previousJwt = config.auth.jwtSecret

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database.')
    await connectDb()
    await seedActiveTeam(teamId, userId)
    config.auth.jwtSecret = randomUUID()
  })
  afterAll(async () => {
    config.auth.jwtSecret = previousJwt
    await removeTestTeam(teamId)
    await closeDb()
  })

  for (const next of ['normal turn', 'compaction'] as const)
    test(`a persisted search notice does not block a ${next}`, async () => {
      const sessionId = randomUUID()
      const channelId = randomUUID()
      const noticeId = randomUUID()
      const priorId = randomUUID()
      const now = new Date()
      const bot: AgentConversation = {
        sessionId,
        userId,
        teamId,
        agentRuntime: ENGINE,
        runtimeId,
        avatar: 'bot',
        title: 'Bot',
        firstMessage: 'Hello',
        messageCount: 1,
        createdAt: now,
        lastActiveAt: now,
        generalAccess: 'none',
      }
      const transcript = () => agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()
      const noFetch = spyOn(globalThis, 'fetch').mockRejectedValue(
        new Error('Unexpected HTTP request.'),
      )

      sent.length = 0
      installTurnRunner({
        runAgentForTrigger,
        claimAgentRunOrEnqueue,
        claimAgentRunForSession,
        hasActiveAgentRunForSession,
      })
      try {
        await agentConversations().insertOne(bot)
        await agentMessages().insertOne({
          sessionId,
          userId,
          messageId: priorId,
          index: 0,
          role: 'assistant',
          parts: [{ type: 'text', text: priorText }],
          createdAt: now,
          updatedAt: now,
        })
        await expect(
          runAgentForTrigger({
            sessionId,
            userId,
            teamId,
            firstMessage: bot.firstMessage,
            source: 'agent.resource',
            origin: 'trigger',
            channelIds: [channelId],
            messages: [
              {
                id: noticeId,
                role: 'user',
                metadata: systemSender(publicSearchNoticeId(channelId, noticeId), 'Anthropic'),
                parts: [{ type: 'text', text: searchText }],
              },
            ],
          }),
        ).rejects.toMatchObject({ code: 'public_search_unavailable' })
        expect(sent).toEqual([])
        expect((await transcript()).map(({ role, messageId }) => ({ role, messageId }))).toEqual([
          { role: 'assistant', messageId: priorId },
          { role: 'user', messageId: noticeId },
        ])
        if (next === 'compaction') {
          const _id = new ObjectId()
          const expires = new Date(now.getTime() + 60_000)

          await idleCompactions().insertOne({
            _id,
            sessionId,
            userId,
            teamId,
            turnId: priorId,
            source: 'context_threshold',
            sourceId: model,
            status: 'threshold_pending',
            threshold: { replyId: priorId, epoch: 'epoch', revision: 1, model, limit: 10000 },
            compactAt: now,
            deadlineAt: expires,
            expiresAt: expires,
            expireAt: expires,
            contextTokens: 9000,
            createdAt: now,
            updatedAt: now,
          })
          const result = await processDueIdleCompactions(now, {
            loadPriorMessages: (intent) =>
              loadIdleCompactionPriorMessages(intent, persistedMessageToUiMessage),
            thresholdSession: async () => ({
              sessionId: 'inner-session',
              epoch: 'epoch',
              revision: 1,
              usage: { model, usedTokens: 9000, limitTokens: 10000 },
            }),
          })

          expect(result).toEqual({ expired: 0, completed: 1, skipped: 0, failed: 0 })
          expect(await idleCompactions().findOne({ _id })).toMatchObject({ status: 'completed' })
          expect(sent[0]).toMatchObject({
            text: '/compact',
            compaction: { target: { sessionId: 'inner-session' } },
          })
        } else {
          const messageId = randomUUID()
          const text = 'Continue the conversation'
          const normal = await startConversationTurn(
            { targetSessionId: sessionId, userId, teamId, messageId, locale: 'en-US' },
            bot,
            text,
            'agent.thread',
            {
              version: 1,
              source: 'nuphos',
              sentAt: now.toISOString(),
              sender: { type: 'user', id: userId, displayName: 'Owner' },
            },
          )

          expect(normal.status).toBe('started')
          expect(await normal.run).toBe('stop')
          expect(sent[0]).toMatchObject({ text, compaction: undefined })
          expect((await transcript()).some((message) => message.messageId === messageId)).toBe(true)
        }
        expect(sent).toHaveLength(1)
        expect(sent[0]?.publicSearchRevision).toBeUndefined()
        expect(JSON.stringify(sent)).not.toContain(searchText)
        const turnKey = sent[0]?.undoKey

        expect(turnKey).toEqual(expect.any(String))
        expect(await transcript()).toContainEqual(
          expect.objectContaining({
            role: 'assistant',
            parts: [
              { type: 'text', text: fakeReply },
              { type: TURN_PART, data: { turnKey } },
            ],
          }),
        )
        expect((await transcript()).filter(({ messageId }) => messageId === noticeId)).toHaveLength(
          1,
        )
        expect(noFetch).not.toHaveBeenCalled()
      } finally {
        noFetch.mockRestore()
        resetTurnRunner()
        await idleCompactions().deleteMany({ sessionId })
        await agentMessages().deleteMany({ sessionId })
        await agentConversations().deleteOne({ sessionId })
      }
    })
})
