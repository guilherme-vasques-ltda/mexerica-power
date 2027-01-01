import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { mcpMessageFromHttp } from '@/lib/mcp/http-response'
import { redisEnabled } from '@/lib/redis'
import { externalConnections, externalKeys } from '@/mexerica/external-mcp/collections'
import { RESOURCE_PATH, SCOPE } from '@/mexerica/external-mcp/contract'
import { createExternalMcp } from '@/mexerica/external-mcp/routes'
import { issueKeys } from '@/mexerica/external-mcp/store'

import { base, conversationConsent, listingResource, proposal } from './rotas-oauth-fixture'

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the actual listing resource accepts its own OAuth key for listing and refuses conversation tools',
  async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !config.mongoDb.includes('test') ||
      redisEnabled()
    )
      throw new Error('Disposable Mongo and local rate limits required')
    await connectDb()
    const holder = new ObjectId()
    const team = new ObjectId()
    const userId = holder.toHexString()
    const teamId = team.toHexString()
    const now = new Date()
    const connection = {
      _id: randomUUID(),
      userId,
      teamId,
      clientId: randomUUID(),
      clientName: 'Synthetic listing app',
      redirectUri: 'https://client.test/callback',
      botIds: [],
      grantedAt: now,
      expiresAt: new Date(now.getTime() + 60_000),
    }
    const parts = createExternalMcp(
      async (_, next) => {
        await next()
      },
      {
        baseUrl: () => base,
        available: () => true,
        manageable: () => true,
      },
    )
    const app = new Hono()
      .route(RESOURCE_PATH, parts.resource)
      .route('/.well-known', parts.discovery)

    try {
      await users().insertOne({
        _id: holder,
        email: `${userId}@example.invalid`,
        name: 'Synthetic holder',
        username: userId,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertOne({
        _id: team,
        ownerID: holder,
        name: 'Synthetic team',
        avatarUrl: '',
        contactEmails: [],
        members: [{ userId: holder, role: 'ADMINISTRATOR', joinedAt: now }],
        createdAt: now,
        updatedAt: now,
      })
      await externalConnections().insertOne(connection)
      const { access } = await issueKeys(connection)
      const call = async (method: string, params?: object) => {
        const response = await app.request(RESOURCE_PATH, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${access}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2025-11-25',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        })

        expect(response.status).toBe(200)

        return mcpMessageFromHttp(
          response.headers.get('Content-Type') ?? '',
          await response.text(),
          1,
        )
      }
      const metadata = await app.request(`/.well-known/oauth-protected-resource${RESOURCE_PATH}`)

      expect(await metadata.json()).toMatchObject({
        resource: listingResource,
        scopes_supported: [SCOPE],
      })
      expect(await call('tools/list')).toMatchObject({ result: { tools: [{ name: 'bots_list' }] } })
      expect(await call('tools/call', { name: 'bots_list', arguments: {} })).toMatchObject({
        result: { structuredContent: { bots: [] } },
      })
      for (const attempt of [
        { name: 'check_in', arguments: {} },
        {
          name: 'return_directed_reply',
          arguments: { request_id: randomUUID(), text: 'Synthetic reply' },
        },
      ]) {
        const rejected = (await call('tools/call', attempt)) as {
          error?: unknown
          result?: { isError?: boolean }
        }

        expect(rejected.error !== undefined || rejected.result?.isError === true).toBe(true)
      }
      const separate = conversationConsent()

      expect(separate.allows(access, proposal, 'conversation:pull', 1)).toBe(false)
      expect(separate.allows(access, proposal, 'conversation:reply', 1)).toBe(false)
    } finally {
      await externalKeys().deleteMany({ userId })
      await externalConnections().deleteMany({ userId })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: holder })
      await closeDb()
    }
  },
)
