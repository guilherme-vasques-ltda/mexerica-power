import { randomBytes, randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { useIdentity } from '@/lib/test/doubles/identity'
import { devices } from '@/lib/vault'

import { answerChatConnect, defaultChatAnswerDeps } from '../chat-connect-answer'
import { managedConnections } from '../connection-policy-routes'
import { mongoConnectionPolicyStore } from '../connection-policy-store'

import { liveGrant } from './live'
import { assistedCall, toolFingerprint } from './proxy'
import { pageProfile } from './read.fixture'

import type { Grant } from './contract'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = randomUUID()
const requestId = randomUUID()
const executionId = randomUUID()
const deviceId = randomUUID()
const id = new ObjectId()
const serverId = id.toHexString()
const connection = `mcp:${serverId}`
const pair = { teamId, botId: sessionId, connection }

useIdentity({
  getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' }),
  getTeamMembers: () => Promise.resolve([{ id: userId }]),
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the card’s selected read reaches one verified read, never a write or a revoked server',
  async () => {
    await connectDb()
    const date = new Date()
    const tools = [{ name: 'list' }, { name: 'edit', annotations: { readOnlyHint: true } }]
    const grant: Grant = {
      profile: 'page-v1',
      id: randomUUID(),
      teamId,
      userId,
      deviceId,
      sessionId,
      botId: sessionId,
      requestId,
      serverId,
      revision: date.toISOString(),
      issuer: 'https://example.com',
      resource: 'https://example.com/mcp',
      scopes: ['catalog:read'],
      fingerprint: toolFingerprint(tools),
    }
    const grants = db().collection<Grant & { _id: string }>('mexerica_mcp_device_grants')
    const use = { ...grant, executionId, signal: new AbortController().signal }
    const calls: string[] = []
    const run = (name: string) => {
      const raw = JSON.stringify({
        jsonrpc: '2.0',
        method: 'tools/call',
        id: 3,
        params: { name, arguments: {} },
      })

      return assistedCall(use, grant, raw, {
        active: (scope) => liveGrant({ userId, sessionId }, scope, grant),
        profiles: [pageProfile(grant.fingerprint)],
        confirm: () => Promise.resolve(true),
        challenge: (q) =>
          Promise.resolve({
            nonce: q.nonce,
            expiresAt: Date.now() + 60_000,
            access: randomBytes(32).toString('hex'),
          }),
        fetch: (_url, init) => {
          const request = JSON.parse(String(init?.body)) as {
            method: string
            id: number
            params: { name: string }
          }
          const result: Record<string, unknown> = {}

          if (request.method === 'initialize') result.protocolVersion = '2025-03-26'
          if (request.method === 'tools/list') result.tools = tools
          if (request.method === 'tools/call') {
            calls.push(request.params.name)
            result.items = []
          }

          return Promise.resolve(Response.json({ jsonrpc: '2.0', id: request.id, result }))
        },
      })
    }

    try {
      await agentConversations().insertOne({
        sessionId,
        userId,
        teamId,
        avatar: 'fixture',
        generalAccess: 'none',
        claudeCodePreviewContext: { activeTurnKey: executionId, activeTurnOrigin: 'user' },
        inputRequests: [
          {
            id: requestId,
            category: 'preference',
            status: 'open',
            question: 'Connect?',
            askedAt: date,
            mexericaConnect: {},
          },
        ],
      } as never)
      await teamMcpServers().insertOne({
        _id: id,
        teamId,
        name: 'example',
        url: grant.resource,
        headers: [],
        createdBy: userId,
        createdAt: date,
        updatedAt: date,
      })
      await devices().insertOne({
        _id: deviceId,
        userId,
        state: 'enrolled',
        publicKey: 'fixture',
        name: 'fixture',
        createdAt: date,
      })
      await grants.insertOne({ ...grant, _id: grant.id })
      await mongoConnectionPolicyStore.save(
        pair,
        { mode: 'selected', effects: ['read'] },
        0,
        userId,
      )
      await expect(run('list')).rejects.toThrow()
      const result = await answerChatConnect(
        {
          userId,
          teamId,
          role: 'ADMINISTRATOR',
          requestId,
          sessionId,
          connection,
          botIds: [sessionId],
        },
        {
          ...defaultChatAnswerDeps,
          managedConnections,
          ownBot: () => Promise.resolve(true),
          store: mongoConnectionPolicyStore,
          publish: async ({ answer }) => {
            await answer((renderedText) => ({ renderedText }) as never)
          },
        },
      )

      expect(result.forThisBot).toBe(true)
      expect((await run('list')).id).toBe(3)
      await expect(run('edit')).rejects.toThrow()
      await mongoConnectionPolicyStore.save(
        pair,
        { mode: 'selected', effects: ['edit'] },
        1,
        userId,
      )
      await expect(run('list')).rejects.toThrow()
      await mongoConnectionPolicyStore.save(
        pair,
        { mode: 'selected', effects: ['read'] },
        2,
        userId,
      )
      await grants.deleteOne({ _id: grant.id })
      await expect(run('list')).rejects.toThrow()
      expect(calls).toEqual(['list'])
    } finally {
      await grants.deleteOne({ _id: grant.id })
      await db().collection('mexerica_connection_policies').deleteMany(pair)
      await devices().deleteOne({ _id: deviceId })
      await teamMcpServers().deleteOne({ _id: id })
      await agentConversations().deleteOne({ sessionId })
      await closeDb()
    }
  },
)
