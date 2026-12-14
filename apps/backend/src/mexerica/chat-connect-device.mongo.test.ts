import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { useIdentity } from '@/lib/test/doubles/identity'
import { devices } from '@/lib/vault'

import { defaultChatAnswerDeps } from './chat-connect-answer'
import { completeDeviceCard } from './chat-connect-device'
import { deliver } from './chat-connect-publisher'
import { managedConnections } from './connection-policy-routes'

import type { ChatAnswerDeps } from './chat-connect-answer'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = randomUUID()
const sessionId = randomUUID()
const requestId = randomUUID()
const owner = { userId, teamId, deviceId, sessionId, requestId }
const serverId = new ObjectId()
const date = new Date()

useIdentity({
  getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' }),
  getTeamMembers: () => Promise.resolve([{ id: userId }]),
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'device proof, explicit selection and a single wake commit together for the owner',
  async () => {
    await connectDb()
    try {
      await agentConversations().insertOne({
        userId,
        teamId,
        sessionId,
        avatar: 'fixture',
        generalAccess: 'none',
        credentialAccess: { mcpServerIds: [] },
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
      await devices().insertOne({
        _id: deviceId,
        userId,
        state: 'enrolled',
        publicKey: 'fixture',
        name: 'fixture',
        createdAt: date,
      })
      await teamMcpServers().insertOne({
        _id: serverId,
        teamId,
        name: 'example',
        url: 'https://example.com/mcp',
        createdBy: userId,
        headers: [],
        updatedAt: date,
        createdAt: date,
      })
      let delivered = 0
      const deps: ChatAnswerDeps = {
        ...defaultChatAnswerDeps,
        managedConnections,
        ownBot: (_user, _team, bot) => Promise.resolve(bot === sessionId),
        store: {
          read: () => Promise.resolve({ mode: 'selected', effects: ['read'], revision: 1 }),
        },
        publish: async (args) => {
          const text = await args.answer(
            (renderedText) =>
              ({ renderedText, source: 'agent.resource', answers: { id: requestId } }) as never,
          )

          if (!text) throw new Error('card closed')
          await deliver(
            args,
            async () =>
              ({
                startConversationTurn: async () => {
                  delivered++

                  return { status: 'started', run: Promise.resolve(undefined) }
                },
              }) as never,
          )
        },
      }
      let verified = false
      const channel = {
        verified: () =>
          Promise.resolve({
            ...owner,
            botId: sessionId,
            serverId: serverId.toHexString(),
            fingerprint: 'a'.repeat(64),
            revision: date.toISOString(),
            expiresAt: Date.now() + 10_000,
          }),
        active: () => Promise.resolve(true),
        consume: () => Promise.resolve(verified),
      }

      expect(await completeDeviceCard(owner, deps)).toBe(false)
      expect(await completeDeviceCard({ ...owner, userId: 'another' }, deps, channel)).toBe(false)
      await expect(completeDeviceCard(owner, deps, channel)).rejects.toThrow('MCP consent expired')
      const afterFailure = await agentConversations().findOne({ sessionId })

      expect(afterFailure?.credentialAccess?.mcpServerIds).toEqual([])
      expect(afterFailure?.inputRequests).toHaveLength(1)
      expect(delivered).toBe(0)
      verified = true
      const results = await Promise.allSettled([
        completeDeviceCard(owner, deps, channel),
        completeDeviceCard(owner, deps, channel),
      ])

      expect(
        results.filter((result) => result.status === 'fulfilled' && result.value),
      ).toHaveLength(1)
      expect(delivered).toBe(1)
      const done = await agentConversations().findOne({ sessionId })

      expect(done?.credentialAccess?.mcpServerIds).toEqual([serverId.toHexString()])
      expect(done?.credentialAccess?.allCredentials).toBeUndefined()
      expect(done?.closedInputRequests).toHaveLength(1)
    } finally {
      await devices().deleteOne({ _id: deviceId })
      await teamMcpServers().deleteOne({ _id: serverId })
      await agentConversations().deleteOne({ sessionId })
      await closeDb()
    }
  },
)
