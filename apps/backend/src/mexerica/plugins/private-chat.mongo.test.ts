// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { describe, test, expect, spyOn } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { postChannelMessage } from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import * as channelRouter from '@/mexerica/channel-router'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { advance } from './dispatch'
import { createPluginRoutes } from './routes'
import { codingProviders, services } from './runtime'
import { pluginConnections, pluginPlans } from './store'

import type { Target } from './adapter'
import type { Snapshot } from './contract'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

describe.skipIf(!process.env.TEST_MONGODB_URI)('Signed-in private plugin chat', () => {
  test('real auth, team, signed channel post, native tool discovery, draft, human confirmation and delivery', async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    const original = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    const key = config.byos.linear.encryptionKey
    const owner = new ObjectId(),
      team = new ObjectId()
    const userId = owner.toHexString(),
      teamId = team.toHexString()
    const bot = randomUUID(),
      chat = randomUUID(),
      postId = randomUUID(),
      stream = randomUUID()
    const run = createAgentRun(userId, bot, stream, undefined, { channelIds: [chat] })
    const now = new Date()
    const row = (sessionId: string): AgentConversation => ({
      sessionId,
      userId,
      teamId,
      title: sessionId,
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      generalAccess: 'none',
    })
    const sender: MessageMetadata = {
      version: 1,
      sender: { type: 'user', id: userId, displayName: 'Owner' },
      source: 'nuphos',
      sentAt: now.toISOString(),
    }
    const quiet = spyOn(channelRouter, 'addressedAgents').mockResolvedValue([])

    try {
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
      config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      await users().insertOne({
        _id: owner,
        name: userId,
        username: userId,
        email: userId + '@example.invalid',
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertOne({
        _id: team,
        name: 'Plugins',
        avatarUrl: '',
        ownerID: owner,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: owner, joinedAt: now, role: 'ADMINISTRATOR' }],
      })
      const room: AgentConversation = { ...row(chat), kind: 'channel', agentSessionIds: [bot] }

      await agentConversations().insertMany([{ ...row(bot), avatar: 'test' }, room])
      const token = await createUserSession(userId)
      const launched: string[] = []
      const deps = {
        ...services,
        adapters: {
          ...services.adapters,
          capy: {
            ...services.adapters.capy,
            resolve: async (target: Target) => target,
            verify: async () => 'Private',
            launch: async () => {
              launched.push('sent')

              return { id: 'receipt', status: 'running' as const }
            },
          },
        },
      }
      const app = new Hono()
        .route('/mexerica-plugins', createPluginRoutes(deps))
        .onError(errorHandler)
      const request = (body: unknown, auth = token) =>
        app.request('/mexerica-plugins/' + teamId, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + auth, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      const list = { kind: 'list', sessionId: chat }

      expect((await request(list, signNuphosToken(userId, 60))).status).toBe(403)
      expect((await request(list, 'invalid')).status).toBe(401)
      const response = await request({
        kind: 'connect',
        name: 'Checkout',
        target: { provider: 'capy', project: 'checkout' },
        token: 'fake',
        grants: { [bot]: 'approve' },
      })

      expect(response.status).toBe(200)
      expect(await codingProviders({ userId, teamId }, bot)).toEqual(['capy'])
      expect(await codingProviders({ userId, teamId }, 'other')).toEqual([])
      const data = (await response.json()) as Snapshot
      const destination = data.destinations[0]!.id

      await postChannelMessage(room, {
        id: postId,
        text: 'Manda ao Capy no projeto Checkout criar testes',
        metadata: sender,
        signedIn: true,
      })
      agentRuns.set(run.key, run)
      const stamp = async (id: string, metadata: MessageMetadata) => {
        await persistPreviewTurnContext(
          {
            sessionId: bot,
            teamId,
            userId,
            actorUserId: userId,
            humanTurn: false,
            origin: 'trigger',
            messages: [{ role: 'user', id, metadata, parts: [{ type: 'text', text: 'Task' }] }],
            run: { streamId: stream },
          } as unknown as PreviewChatTurnArgs,
          id,
        )

        return nuphosToolsMcp(await resolvePreviewToolContext({ userId, teamId, sessionId: bot }))
      }
      const { tools } = await stamp(postId, {
        ...systemSender('channel:' + chat, 'Chat'),
        channelPost: { id: postId, sender: sender.sender, text: 'Task', more: 0 },
      })

      expect(tools.plugin_propose).toBeDefined()
      expect(tools.plugin_local_finish).toBeUndefined()
      expect(tools.plugin_confirm).toBeUndefined()
      expect(
        (
          await tools.plugin_propose!({
            project: 'Checkout',
            steps: [{ destination, prompt: 'Create tests', result: false }],
          })
        ).isError,
      ).toBeFalsy()
      const snapshot = (await (await request(list)).json()) as Snapshot
      const plan = snapshot.plans[0]!

      expect(plan.sessionId).toBe(chat)
      const confirm = { kind: 'confirm', id: plan.id, revision: plan.revision }

      expect((await request(confirm, signNuphosToken(userId, 60))).status).toBe(403)
      expect(launched).toHaveLength(0)
      expect((await request(confirm)).status).toBe(200)
      await advance(deps, { teamId, userId }, plan.id)
      expect(launched).toEqual(['sent'])
      await agentMessages().updateOne(
        { sessionId: chat, messageId: postId },
        { $unset: { signedInPostId: '' } },
      )
      expect((await tools.plugin_status!({})).isError).toBe(true)
      const wake = await stamp(
        'plugins-' + plan.id + '-local-0',
        systemSender('mexerica:plugins', 'Mexerica Plugins'),
      )

      expect(wake.tools.plugin_local_finish).toBeDefined()
      expect(wake.tools.plugin_propose).toBeUndefined()
      run.done = true
      expect((await wake.tools.plugin_status!({})).isError).toBe(true)
    } finally {
      quiet.mockRestore()
      run.releaseOwnership()
      agentRuns.delete(run.key)
      config.byos.linear.encryptionKey = key
      if (original === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = original
      await pluginConnections().deleteMany({ teamId })
      await pluginPlans().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await userSessions().deleteMany({ userId })
      await users().deleteOne({ _id: owner })
      await teams().deleteOne({ _id: team })
      await closeDb()
    }
  }, 20000)
})
