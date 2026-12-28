// Local exercise of the official MCP client against the real bridge. No provider is contacted.
import { randomUUID } from 'node:crypto'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import * as outbound from '@/lib/net/safe-outbound'

import { messageSearchIndex } from '../search/store'
import { seedTeam, seedUser } from '../team-data/origin/fixtures'

import { ringDueBells } from './bell'
import { externalBotProviders } from './providers'
import { createBotBridge, GROK_BRIDGE_PATH } from './routes'
import { bridgeLinks } from './store'

import type { list } from './channel'
import type { checkInView } from './connector'
import type { BridgeProvider } from './providers'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '44'.repeat(32)

const app = new Hono().route(
  GROK_BRIDGE_PATH,
  createBotBridge({
    global: true,
    allowed: [],
    takeSlot: () => Promise.resolve('allowed' as const),
  }),
)

function ownerSession(teamId: string, token: string) {
  return async <T>(op: { kind: string; [key: string]: unknown }) => {
    const result = await app.request(`${GROK_BRIDGE_PATH}/owner/${teamId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(op),
    })

    expect(result.status, `Owner operation ${op.kind}`).toBe(200)

    return (await result.json()) as T
  }
}

async function connect(provider: BridgeProvider, credential: string) {
  const byAddress = externalBotProviders[provider].privateAddress
  const path = byAddress ? `/k/${credential}/mcp` : '/mcp'
  const endpoint = new URL(`https://bridge.invalid${GROK_BRIDGE_PATH}${path}`)
  const client = new Client({ name: provider, version: '1.0.0' })

  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: byAddress ? {} : { headers: { Authorization: `Bearer ${credential}` } },
      fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
    }),
  )
  const { tools } = await client.listTools()
  const names = tools.map(({ name }) => name)

  expect(names, `${provider} discovery`).toContain('check_in')
  expect(names, `${provider} discovery`).toContain('return_directed_reply')

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })

    expect(result.isError, `${provider} ${name}`).not.toBe(true)

    return result.structuredContent
  }

  return {
    close: () => client.close(),
    checkIn: async () => (await call('check_in', {})) as ReturnType<typeof checkInView>,
    reply: (requestId: string, text: string) =>
      call('return_directed_reply', { request_id: requestId, text }),
  }
}

async function pair(
  owner: ReturnType<typeof ownerSession>,
  provider: BridgeProvider,
  channel: string,
) {
  const name = externalBotProviders[provider].label
  const invite = await owner<{ id: string; code: string }>({
    kind: 'invite',
    provider,
    name,
    account: 'Fixture',
  })
  const { credential } = await owner<{ credential: string }>({ kind: 'enroll', ...invite })
  const { id } = invite

  await owner({ kind: 'attach', id, channel, mode: 'direct' })
  if (provider === 'grok')
    await owner({ kind: 'bell', id, url: 'https://grok.com/r/fixture', key: randomUUID() })

  return {
    name,
    channel,
    id,
    client: await connect(provider, credential),
    async reconnect() {
      this.client = await connect(provider, credential)
    },
  }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'Grok Bot, Muse and Dots each finish two MCP turns, including a lost check-in and reply retry',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const user = await seedUser(`${randomUUID()}@example.invalid`)
    const team = await seedTeam(user)
    const userId = user.toHexString()
    const teamId = team.toHexString()
    const notices: unknown[] = []
    const webhook = spyOn(outbound, 'pinnedFetch').mockImplementation((_url, init) => {
      notices.push(JSON.parse(String(init?.body)))

      return Promise.resolve(new Response(null, { status: 200 }))
    })
    const bots: Awaited<ReturnType<typeof pair>>[] = []

    try {
      const owner = ownerSession(teamId, await createUserSession(userId))
      const now = new Date()

      for (const provider of ['grok', 'muse', 'dots'] as const) {
        const channel = randomUUID()

        await agentConversations().insertOne({
          teamId,
          userId,
          sessionId: channel,
          title: provider,
          firstMessage: '',
          createdAt: now,
          lastActiveAt: now,
          messageCount: 0,
          generalAccess: 'none',
          kind: 'channel',
        })
        bots.push(await pair(owner, provider, channel))
      }

      for (const round of [1, 2]) {
        // Queue all three first. A client that accidentally gets another Bot's mail must fail.
        const pending = []

        for (const bot of bots) {
          const { name, channel, id } = bot
          const text = `${name} turn ${String(round)}`
          const ask = { kind: 'ask', id, channel, request: randomUUID(), text }
          const turn = await owner<{ id: string }>(ask)

          expect(await owner<typeof turn>(ask), `${text} send retry`).toEqual(turn)
          pending.push({ bot, text, requestId: turn.id })
        }

        // Run the actual Grok wake sweep without waiting for the interval between rings.
        await bridgeLinks().updateOne({ _id: bots[0]!.id }, { $set: { 'bell.dueAt': new Date(0) } })
        await ringDueBells([])
        expect(notices).toHaveLength(round)
        expect(notices.at(-1)).toEqual({ event: 'mexerica.message_waiting', waiting: 1 })

        for (const [i, { bot, text, requestId }] of pending.entries()) {
          const { name, id, channel } = bot
          const expected = [{ request_id: requestId, text, author: 'owner' as const }]
          let view = await bot.client.checkIn()

          expect(view, `${text} receipt`).toMatchObject({ you: name, conversation: 'direct' })
          expect(view.waiting, `${text} isolation`).toEqual(expected)
          const other = bots[(i + 1) % bots.length]!.client

          expect(await other.reply(requestId, 'Wrong Bot'), `${text} foreign reply`).toEqual({
            status: 'rejected',
          })
          if (round === 2) {
            // Drop the connection before answering. The next client must wait for the claim.
            await bot.client.close()
            await bot.reconnect()
            expect((await bot.client.checkIn()).waiting, `${text} active claim`).toEqual([])
            const expired = await bridgeLinks().updateOne(
              { _id: id },
              { $set: { 'turns.$[target].claimUntil': new Date(0) } },
              {
                arrayFilters: [{ 'target.id': requestId, 'target.claimUntil': { $type: 'date' } }],
              },
            )

            expect(expired.modifiedCount, `${text} claim expiry`).toBe(1)
            view = await bot.client.checkIn()
            expect(view.waiting, `${text} recovery`).toEqual(expected)
          }

          const job = view.waiting[0]!
          const answer = `Received ${job.text}`
          const send = () => bot.client.reply(job.request_id, answer)

          expect(await send(), `${text} reply`).toEqual({ status: 'applied' })
          expect(await send(), `${text} reply retry`).toEqual({ status: 'duplicate' })
          expect((await bot.client.checkIn()).waiting, `${text} drained`).toEqual([])
          const messages = await agentMessages()
            .find({ userId, sessionId: channel })
            .sort({ index: 1 })
            .toArray()

          expect(messages, `${text} transcript length`).toHaveLength(2 * round)
          expect(messages.at(-1), `${text} routed reply`).toMatchObject({
            messageId: `bridge-reply-${requestId}`,
            parts: [{ type: 'text', text: answer }],
            metadata: {
              sender: { type: 'agent', id, displayName: name },
              replyTo: { id: `bridge-request-${requestId}`, text },
            },
          })
        }

        const links = await owner<Awaited<ReturnType<typeof list>>>({ kind: 'list' })

        for (const { bot, text, requestId } of pending) {
          const link = links.find(({ id }) => id === bot.id)

          expect(link?.conversations, `${text} delivery report`).toEqual([
            {
              channel: bot.channel,
              kind: 'direct',
              waiting: false,
              delivery: {
                requestId,
                ...(link?.wake === 'bell' && { noticeAcceptedAt: expect.any(String) }),
                fetchedAt: expect.any(String),
                answeredAt: expect.any(String),
              },
            },
          ])
        }
      }
    } finally {
      webhook.mockRestore()
      await Promise.all(bots.map((bot) => bot.client.close()))
      await bridgeLinks().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await messageSearchIndex().deleteMany({ teamId })
      await userSessions().deleteMany({ userId })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: user })
      await closeDb()
    }
  },
  30_000,
)
