import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'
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

import { appClick } from '../berga/autonomy-read-click'
import { advance } from '../plugins/dispatch'
import { createPluginRoutes } from '../plugins/routes'
import { services } from '../plugins/runtime'
import { pluginConnections, pluginPlans } from '../plugins/store'

import { withPlanStatus } from './execution'
import { planStatusReceipts } from './mongo-ledger'
import { planStatusPermissions } from './permission'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { Permission } from '../berga/autonomy-read'
import type { Target } from '../plugins/adapter'
import type { Snapshot } from '../plugins/contract'

const TOOL = 'mcp__nuphos-tools__plugin_status'
const never = async () => false

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the owner allows a plan for seven days in the private chat, sees it, and takes it back',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    const original = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    const key = config.byos.linear.encryptionKey
    const owner = new ObjectId()
    const team = new ObjectId()
    const userId = owner.toHexString()
    const teamId = team.toHexString()
    const [bot, chat, postId, stream] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const run = createAgentRun(userId, bot, stream, undefined, { channelIds: [chat] })
    const now = new Date()
    const row = (sessionId: string): AgentConversation => ({
      sessionId,
      userId,
      teamId,
      title: 'Bot',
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
      const deps = {
        ...services,
        adapters: {
          ...services.adapters,
          capy: {
            ...services.adapters.capy,
            resolve: async (target: Target) => target,
            verify: async () => 'Private',
            launch: async () => ({ id: 'receipt', status: 'running' as const }),
          },
        },
      }
      const app = new Hono()
        .route('/mexerica-plugins', createPluginRoutes(deps))
        .onError(errorHandler)
      const call = (method: string, path = '', body?: unknown, auth = token) =>
        app.request(`/mexerica-plugins/${teamId}${path}`, {
          method,
          headers: { Authorization: 'Bearer ' + auth, 'content-type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
      const connected = (await (
        await call('POST', '', {
          kind: 'connect',
          name: 'Checkout',
          target: { provider: 'capy', project: 'checkout' },
          token: 'fake',
          grants: { [bot]: 'approve' },
        })
      ).json()) as Snapshot

      await postChannelMessage(room, {
        id: postId,
        text: 'How is it going?',
        metadata: sender,
        signedIn: true,
      })
      agentRuns.set(run.key, run)
      await persistPreviewTurnContext(
        {
          sessionId: bot,
          teamId,
          userId,
          actorUserId: userId,
          humanTurn: false,
          origin: 'trigger',
          messages: [
            {
              role: 'user',
              id: postId,
              metadata: {
                ...systemSender('channel:' + chat, 'Chat'),
                channelPost: { id: postId, sender: sender.sender, text: 'Task', more: 0 },
              },
              parts: [{ type: 'text', text: 'Task' }],
            },
          ],
          run: { streamId: stream },
        } as unknown as PreviewChatTurnArgs,
        'turn-1',
      )
      const ctx = await resolvePreviewToolContext({
        userId,
        teamId,
        sessionId: bot,
        tokenTurnKey: 'turn-1',
        tokenTurnOrigin: 'trigger',
      })
      const native = await nuphosToolsMcp(ctx)

      await native.tools.plugin_propose!({
        project: 'Checkout',
        steps: [{ destination: connected.destinations[0]!.id, prompt: 'Test', result: false }],
      })
      const draft = (
        (await (await call('POST', '', { kind: 'list', sessionId: chat })).json()) as Snapshot
      ).plans[0]!

      await call('POST', '', { kind: 'confirm', id: draft.id, revision: draft.revision })
      await advance(deps, { teamId, userId }, draft.id)
      const input = { planId: draft.id, label: 'Checking progress' }
      const ask = (id: string) =>
        planStatusPermissions({ teamId, userId, sessionId: bot })(
          {
            userId,
            conversationOwnerUserId: userId,
            conversationId: bot,
            request: {
              sessionId: 'runtime',
              rootTool: true,
              options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
              toolCall: { toolCallId: id, title: TOOL, name: TOOL, rawInput: input },
            },
          } as Permission,
          never,
        )
      const read = async (id?: string) => {
        const payload = { params: id ? { _meta: { 'claudecode/toolUseId': id } } : {} }
        const result = await withPlanStatus(native, ctx, payload).tools.plugin_status!(input)

        return { failed: result.isError === true, text: JSON.stringify(result) }
      }
      const answer = async (id: string, duration?: 'sevenDays') => {
        const asked = await ask(id)

        expect(asked).toMatchObject({
          allowed: false,
          shown: { planStatus: { botName: 'Bot', planRef: draft.id.slice(-8) } },
        })
        const wait = {
          kind: 'agent-permission',
          waitId: asked!.waitId,
          userId,
          sessionId: bot,
          ref: id,
          createdAt: 0,
        } as PreviewWait
        const click = appClick(
          {
            userId,
            sessionId: 'login',
            cliToken: undefined,
            agentRun: undefined,
            previewConversationOwnerUserId: undefined,
          },
          { teamId, userId, sessionId: bot },
          duration,
        )!

        await asked!.observe({ decision: 'approved', ...click(wait, true) }, never)
      }

      await answer('once-1')
      expect(await read('once-1')).toMatchObject({ failed: false })
      await answer('week-1', 'sevenDays')
      const first = await read('week-1')

      expect(first.failed).toBe(false)
      expect(first.text).not.toContain('Checkout')
      expect((await read('week-1')).failed).toBe(true)
      expect(await ask('week-2')).toMatchObject({ allowed: true })
      expect((await read('week-2')).failed).toBe(false)

      const path = `/plan-status/${bot}`
      const listed = (await (await call('GET', path)).json()) as { rules: { id: string }[] }

      expect(listed.rules).toHaveLength(1)
      expect((await call('GET', path, undefined, signNuphosToken(userId, 60))).status).toBe(403)
      expect(await ask('week-3')).toMatchObject({ allowed: true })
      const removal = `${path}/${listed.rules[0]!.id}`

      expect((await call('DELETE', removal, undefined, signNuphosToken(userId, 60))).status).toBe(
        403,
      )
      expect(await (await call('DELETE', removal)).json()).toEqual({ revoked: true })
      expect((await read('week-3')).failed).toBe(true)
      expect(await (await call('GET', path)).json()).toEqual({ rules: [] })

      await answer('week-4', 'sevenDays')
      expect((await read()).failed).toBe(true)
      expect(await (await call('GET', path)).json()).toEqual({ rules: [] })

      await answer('week-5', 'sevenDays')
      expect(await ask('week-6')).toMatchObject({ allowed: true })
      await teams().updateOne({ _id: team }, { $set: { 'members.0.joinedAt': new Date(0) } })
      expect((await read('week-6')).failed).toBe(true)
      expect(await ask('week-7')).toMatchObject({ allowed: false })

      run.done = true
      expect(await ask('week-8')).toBeUndefined()
    } finally {
      quiet.mockRestore()
      run.releaseOwnership()
      agentRuns.delete(run.key)
      config.byos.linear.encryptionKey = key
      if (original === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = original
      await planStatusReceipts().deleteMany({ 'scope.teamId': teamId })
      await pluginConnections().deleteMany({ teamId })
      await pluginPlans().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await userSessions().deleteMany({ userId })
      await users().deleteOne({ _id: owner })
      await teams().deleteOne({ _id: team })
      await closeDb()
    }
  },
  120000,
)
