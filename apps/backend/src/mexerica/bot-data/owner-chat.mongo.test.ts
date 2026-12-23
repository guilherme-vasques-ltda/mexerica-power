// The owner's 1:1 chat with their Bot, where the app tells them to ask: it runs as a trigger, and
// only the exact post they sent signed in opens the tool. The card must show up in that chat.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentRuns } from '@/lib/agent/run-admission'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import { botDataToolModule } from './tool'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

useFakeRuntimeRequests()

const team = new ObjectId()
const teamId = team.toHexString()
const owner = new ObjectId().toHexString()
const colleague = new ObjectId().toHexString()
const bot = randomUUID()
const guest = randomUUID()
const direct = randomUUID()
const room = randomUUID()
const now = new Date()

const conversation = (sessionId: string, fields: Partial<AgentConversation>) =>
  ({
    sessionId,
    teamId,
    userId: owner,
    title: 'Flora',
    firstMessage: '',
    createdAt: now,
    lastActiveAt: now,
    messageCount: 0,
    generalAccess: 'none',
    ...fields,
  }) as AgentConversation

/** The Bot's turn that a post in `channel` started, as the server records it. */
async function woken(channel: string, { author = owner, signedIn = true } = {}) {
  const postId = randomUUID()
  const turnKey = randomUUID()
  const sender = { type: 'user' as const, id: author, displayName: 'Ana' }
  const metadata = { version: 1 as const, sender, source: 'nuphos', sentAt: now.toISOString() }

  await agentMessages().insertOne({
    sessionId: channel,
    userId: owner,
    messageId: postId,
    ...(signedIn ? { signedInPostId: postId } : {}),
    role: 'user',
    parts: [{ type: 'text', text: 'example' }],
    metadata,
    index: 0,
    createdAt: now,
  } as never)
  agentRuns.clear()
  const run = createAgentRun(owner, bot, randomUUID(), undefined, { channelIds: [channel] })

  agentRuns.set(run.key, run)
  await persistPreviewTurnContext(
    {
      sessionId: bot,
      userId: owner,
      actorUserId: owner,
      teamId,
      humanTurn: false,
      signedIn,
      origin: 'trigger',
      messages: [
        {
          role: 'user',
          id: postId,
          parts: [{ type: 'text', text: 'example' }],
          metadata: {
            ...systemSender(`channel:${channel}`, 'Chat'),
            channelPost: { id: postId, sender, text: 'example', more: 0 },
          },
        },
      ],
      run,
    } as unknown as PreviewChatTurnArgs,
    turnKey,
  )

  return {
    userId: owner,
    conversationOwnerUserId: owner,
    teamId,
    sessionId: bot,
    locale: 'pt-BR',
    turnKey,
    turnOrigin: 'trigger',
  } as PreviewToolContext
}

function toolOf(ctx: PreviewToolContext) {
  const sent: string[] = []
  const { handlers } = botDataToolModule({
    computers: () => Promise.resolve([{ deviceId: 'mac', label: 'Mac' }]),
    ask: (_device, _team, { request }) => {
      sent.push(String(request.op))

      return Promise.resolve({ result: { ok: true } })
    },
  })

  return { sent, run: (args: Record<string, unknown>) => handlers(ctx).local_data!(args) }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Bot data in the 1:1 chat, on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    for (const id of [owner, colleague])
      await users().insertOne({
        _id: new ObjectId(id),
        name: id,
        username: id,
        email: `${id}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
    await teams().insertOne({
      _id: team,
      name: 'Records',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, colleague].map((id) => ({
        userId: new ObjectId(id),
        joinedAt: now,
        role: 'EDITOR' as const,
      })),
    })
  })
  beforeEach(async () => {
    await agentConversations().insertMany([
      conversation(bot, { avatar: 'test' }),
      conversation(guest, { avatar: 'test', userId: colleague }),
      conversation(direct, { kind: 'channel', agentSessionIds: [bot] }),
      conversation(room, {
        kind: 'channel',
        group: true,
        participantIds: [colleague],
        agentSessionIds: [bot],
      }),
    ])
  })
  afterEach(async () => {
    agentRuns.clear()
    await agentMessages().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ teamId })
  })
  afterAll(async () => {
    await teams().deleteOne({ _id: team })
    await users().deleteMany({ _id: { $in: [new ObjectId(owner), new ObjectId(colleague)] } })
    await closeDb()
  })

  test('the owner asks there, answers the card there, and the dataset is created', async () => {
    const { run, sent } = toolOf(await woken(direct))

    expect((await run({ op: 'list' })).isError).toBeFalsy()
    const created = run({
      op: 'create',
      dataset: 'reading',
      name: 'Leituras',
      unit: 'páginas',
      source: 'Informado por você',
      purpose: 'Acompanhar a leitura',
      labels: { club: 'Clube' },
    })
    let [wait] = await listPendingPreviewWaits(owner, bot)

    for (let i = 0; !wait && i < 100; i++) {
      await Bun.sleep(10)
      ;[wait] = await listPendingPreviewWaits(owner, bot)
    }
    // The 1:1 chat lists only this kind, by the title of the call.
    expect(wait).toMatchObject({ kind: 'agent-permission', ref: wait?.waitId })
    expect(wait?.toolCall?.title).toContain('Leituras (páginas)')
    expect(wait?.toolCall?.title).toContain('Mac')
    expect(sent).toEqual(['list'])
    await resolvePreviewDecision({
      userId: owner,
      sessionId: bot,
      waitId: wait!.waitId,
      kind: wait!.kind,
      payload: { decision: 'approved' },
    } as Parameters<typeof resolvePreviewDecision>[0])
    expect((await created).isError).toBeFalsy()
    expect(sent).toEqual(['list', 'create'])
  })

  test('a group, a colleague, a guest Bot, an unsigned post or an old turn is refused', async () => {
    const refused = async (ctx: PreviewToolContext) => {
      const { run, sent } = toolOf(ctx)

      expect((await run({ op: 'list' })).isError).toBe(true)
      expect(sent).toEqual([])
    }

    await refused(await woken(room))
    await refused(await woken(room, { author: colleague }))
    await refused(await woken(direct, { author: colleague }))
    await refused(await woken(direct, { signedIn: false }))
    const old = await woken(direct)

    expect((await toolOf(old).run({ op: 'list' })).isError).toBeFalsy()
    await refused({ ...old, turnKey: randomUUID() })
    await refused({ ...old, userId: colleague })
    await refused({ ...old, sessionId: guest })
    await agentConversations().updateOne(
      { sessionId: direct },
      { $set: { participantIds: [colleague], group: true } },
    )
    await refused(old)
  })
})
