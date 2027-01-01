// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A made-up team, owner and connection against the real bridge, for the *.mongo.test.ts suites.
import { randomUUID } from 'node:crypto'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { messageSearchIndex } from '../search/store'
import { seedTeam, seedUser } from '../team-data/origin/fixtures'

import { externalBotProviders } from './providers'
import { createBotBridge, GROK_BRIDGE_PATH } from './routes'
import { bridgeLinks } from './store'

import type { list } from './channel'
import type { checkInView } from './connector'
import type { BridgeProvider } from './providers'

type Operation = { kind: string; [key: string]: unknown }
type View = ReturnType<typeof checkInView>
type Pulled = {
  request: { id: string; question: string } | null
  pending_rooms?: string[]
  next?: string
}

const app = new Hono().route(
  GROK_BRIDGE_PATH,
  createBotBridge({
    global: true,
    allowed: [],
    takeSlot: () => Promise.resolve('allowed' as const),
  }),
)

async function connect(provider: BridgeProvider, credential: string) {
  const byAddress = externalBotProviders[provider].privateAddress
  const path = byAddress ? `/k/${credential}/mcp` : '/mcp'
  const client = new Client({ name: provider, version: '1.0.0' })

  await client.connect(
    new StreamableHTTPClientTransport(new URL(`https://bridge.invalid${GROK_BRIDGE_PATH}${path}`), {
      requestInit: byAddress ? {} : { headers: { Authorization: `Bearer ${credential}` } },
      fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
    }),
  )
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })

    if (result.isError) throw new Error(`${name} refused`)

    return result.structuredContent
  }
  const scoped = (roomId?: string) => (roomId ? { room_id: roomId } : {})

  return {
    close: () => client.close(),
    guide: () => client.getInstructions(),
    checkIn: async (roomId?: string) => (await call('check_in', scoped(roomId))) as View,
    pull: async (roomId?: string) =>
      (await call('pull_directed_message', scoped(roomId))) as Pulled,
    reply: async (requestId: string, text: string, roomId?: string) =>
      (
        (await call('return_directed_reply', {
          request_id: requestId,
          text,
          ...scoped(roomId),
        })) as { status: string }
      ).status,
  }
}

/** `testUri` is the disposable database the suite was told to use; any other one is refused. */
export async function bridgeFixture(testUri: string | undefined) {
  if (!testUri || config.mongoUri !== testUri || !config.mongoDb.includes('test'))
    throw new Error('Disposable Mongo required')
  await connectDb()
  const user = await seedUser(`${randomUUID()}@example.invalid`)
  const team = await seedTeam(user)
  const userId = user.toHexString()
  const teamId = team.toHexString()
  const token = await createUserSession(userId)
  const clients: { close: () => Promise<void> }[] = []
  const request = (op: Operation) =>
    app.request(`${GROK_BRIDGE_PATH}/owner/${teamId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(op),
    })
  const owner = async <T>(op: Operation) => {
    const result = await request(op)

    expect(result.status, `Owner operation ${op.kind}`).toBe(200)

    return (await result.json()) as T
  }
  const seedChannel = async (title: string) => {
    const channel = randomUUID()
    const now = new Date()

    await agentConversations().insertOne({
      teamId,
      userId,
      sessionId: channel,
      title,
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      generalAccess: 'none',
      kind: 'channel',
    })

    return channel
  }

  return {
    userId,
    teamId,
    request,
    owner,
    seedChannel,
    async pair(provider: BridgeProvider) {
      const channel = await seedChannel(provider)
      const invite = await owner<{ id: string; code: string }>({
        kind: 'invite',
        provider,
        name: externalBotProviders[provider].label,
        account: 'Fixture',
      })
      const { credential } = await owner<{ credential: string }>({ kind: 'enroll', ...invite })
      const { id } = invite

      await owner({ kind: 'attach', id, channel, mode: 'direct' })
      const client = await connect(provider, credential)

      clients.push(client)

      return {
        id,
        channel,
        client,
        ask: (text: string, target = channel, requestKey: string = randomUUID()) =>
          owner<{ id: string }>({ kind: 'ask', id, channel: target, request: requestKey, text }),
        room: async (title: string) => {
          const room = await seedChannel(title)

          await owner({ kind: 'attach', id, channel: room, mode: 'room' })

          return room
        },
        link: async () =>
          (await owner<Awaited<ReturnType<typeof list>>>({ kind: 'list' })).find(
            (link) => link.id === id,
          )!,
      }
    },
    replies: async (channel: string) =>
      (
        await agentMessages()
          .find({ userId, sessionId: channel, messageId: /^bridge-reply-/u })
          .sort({ index: 1 })
          .toArray()
      ).map(({ messageId, parts }) => ({
        id: messageId.replace('bridge-reply-', ''),
        text: (parts[0] as { text?: string } | undefined)?.text,
      })),
    async clean() {
      await Promise.all(clients.map((client) => client.close()))
      await bridgeLinks().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await messageSearchIndex().deleteMany({ teamId })
      await userSessions().deleteMany({ userId })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: user })
      await closeDb()
    },
  }
}

export type BridgeFixture = Awaited<ReturnType<typeof bridgeFixture>>
export type PairedBot = Awaited<ReturnType<BridgeFixture['pair']>>
