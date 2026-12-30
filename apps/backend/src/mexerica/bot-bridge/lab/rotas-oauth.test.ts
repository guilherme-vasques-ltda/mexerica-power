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

type Permission = 'conversation:pull' | 'conversation:reply'
type Conversation = { teamId: string; ownerId: string; linkId: string; epoch: string }
type Consent = Conversation & { audience: string; scopes: Permission[]; expiresAt: number }

const base = 'https://mexerica.test'
const conversationResource = `${base}/lab/conversation`
const listingResource = `${base}${RESOURCE_PATH}`

/** Fictitious capabilities for this test. Only the real listing app below uses OAuth keys. */
function conversationConsent() {
  const pending = new Map<symbol, Consent>()
  const issued = new Map<string | symbol, Consent>()

  return {
    request(consent: Consent) {
      const handle = Symbol('proposal')

      pending.set(handle, { ...consent, scopes: [...consent.scopes] })

      return handle
    },
    decide(handle: symbol, ownerId: string, approved: boolean) {
      const proposal = pending.get(handle)

      if (ownerId !== proposal?.ownerId) return
      pending.delete(handle)
      if (!approved || proposal.audience !== conversationResource || !proposal.scopes.length) return
      const key = Symbol('approved conversation')

      issued.set(key, proposal)

      return key
    },
    allows(
      token: string | symbol,
      context: Conversation & { audience: string },
      permission: Permission,
      now: number,
    ) {
      const grant = issued.get(token)

      return Boolean(
        grant?.audience === context.audience &&
        grant.teamId === context.teamId &&
        grant.ownerId === context.ownerId &&
        grant.linkId === context.linkId &&
        grant.epoch === context.epoch &&
        grant.expiresAt > now &&
        grant.scopes.includes(permission),
      )
    },
    revoke: (key: symbol) => issued.delete(key),
  }
}

const proposal: Consent = {
  teamId: 'team',
  ownerId: 'owner',
  linkId: 'link',
  epoch: 'authorization',
  audience: conversationResource,
  scopes: ['conversation:pull'],
  expiresAt: 10_000,
}

test('consent names the conversation and grants pull and reply independently', () => {
  const issuer = conversationConsent()
  const pull = issuer.request(proposal)
  const reply = issuer.request({ ...proposal, scopes: ['conversation:reply'] })
  const refused = issuer.request(proposal)
  const otherAudience = issuer.request({ ...proposal, audience: listingResource })
  const changed = { ...proposal, scopes: [...proposal.scopes] }
  const snapshot = issuer.request(changed)

  changed.scopes.push('conversation:reply')
  expect(issuer.decide(pull, 'another-owner', true)).toBeUndefined()
  expect(issuer.decide(refused, 'owner', false)).toBeUndefined()
  expect(issuer.decide(refused, 'owner', true)).toBeUndefined()
  expect(issuer.decide(otherAudience, 'owner', true)).toBeUndefined()
  const readKey = issuer.decide(pull, 'owner', true)!
  const replyKey = issuer.decide(reply, 'owner', true)!
  const frozenKey = issuer.decide(snapshot, 'owner', true)!

  expect(issuer.decide(pull, 'owner', true)).toBeUndefined()
  expect(issuer.allows(readKey, proposal, 'conversation:pull', 9_999)).toBe(true)
  expect(issuer.allows(readKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 9_999)).toBe(true)
  expect(issuer.allows(replyKey, proposal, 'conversation:pull', 9_999)).toBe(false)
  expect(issuer.allows(frozenKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  for (const mismatch of [
    { audience: listingResource },
    { teamId: 'another-team' },
    { ownerId: 'another-owner' },
    { linkId: 'another-link' },
    { epoch: 'rotated-authorization' },
  ])
    expect(issuer.allows(readKey, { ...proposal, ...mismatch }, 'conversation:pull', 1)).toBe(false)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 10_000)).toBe(false)
  issuer.revoke(replyKey)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  expect(issuer.allows(readKey, proposal, 'conversation:pull', 9_999)).toBe(true)
})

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
