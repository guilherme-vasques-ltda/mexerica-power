import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { withIndexes, withPublicBotsOn } from '../public-bots-test-support'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type * as dbActual from '@/lib/db'

let memory = withIndexes(portabilityDb())

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  getTeamMembers: async () =>
    [
      { id: 'owner', name: 'Olive', email: 'olive@example.com', avatarURL: '' },
      { id: 'mate', name: 'Tom', email: 'tom@example.com', avatarURL: '' },
    ] as never,
})
useAgentDb({
  appendConversationMessages: async ({ sessionId, userId, messages }) => {
    const stored = await agentMessages().find({ sessionId, userId }).toArray()

    for (const [offset, message] of messages.entries())
      await agentMessages().insertOne({
        sessionId,
        userId,
        index: stored.length + offset,
        messageId: message.id,
        role: message.role,
        parts: message.parts,
        metadata: message.metadata,
        createdAt: new Date(),
      } as never)
    await agentConversations().updateOne(
      { sessionId },
      { $set: { messageCount: stored.length + messages.length } },
    )

    return true
  },
})
withPublicBotsOn()

const { agentConversations, agentMessages } = await import('@/lib/agent/db/shared')
const { addChannelAgent } = await import('@/lib/agent/db/channels')
const { runGuestTurns, GUEST_TURN_MARK } = await import('./turn')
const { guestTurnMcp } = await import('./mcp')

// The chat hands the guest turn its post and wake when it loads, as at boot.
await import('@/lib/agent/channel-chat')

const settings = {
  enabled: true,
  guestTurnMcpUrl: 'https://mexerica.example/mexerica-guest-turn/mcp',
  dailyTurns: 5,
}
const job = { teamId: 'team', botId: 'bot', ownerId: 'owner', channelId: 'mate-chat' }
const savedEnabled = config.mexericaPublicBots.enabled

async function seed(sessionId: string, userId: string, extra: Record<string, unknown> = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId: 'team',
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  } as never)
}

let posts = 0

async function say(text: string, at = new Date()) {
  const index = posts++

  await agentMessages().insertOne({
    sessionId: 'mate-chat',
    userId: 'mate',
    index,
    messageId: `post-${index}`,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: 'mate', displayName: 'Tom' },
      source: 'nuphos',
      sentAt: at.toISOString(),
    },
    createdAt: at,
  } as never)
  await agentConversations().updateOne(
    { sessionId: 'mate-chat' },
    { $set: { messageCount: posts } },
  )
}

type Session = {
  mcpServers: { name: string; url: string; headers: { value: string }[] }[]
  env: unknown
}
type Fake = {
  /** How many times a runtime was asked for. */
  starts: number
  sessions: Session[]
  prompts: string[]
  /** What the agent does in its turn, with the turn's bearer and its permission check. */
  act: (bearer: string, ask: (name: string) => Promise<string | undefined>) => Promise<void>
}

function runtime(
  fake: Fake,
  adapter = `claude-agent-acp@0.74.0+mexerica-whatsapp-turn.1+${GUEST_TURN_MARK}`,
) {
  return {
    runtime: async () => {
      fake.starts++

      return { url: 'wss://runtime.example', authKey: 'key', runtimeId: 'rt-1' }
    },
    holdEveryMs: 60_000,
    log: () => {},
    connect: async () => ({
      initialize: async () => ({
        agentCapabilities: {
          _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/adapterVersion': adapter },
          mcpCapabilities: { http: true },
        },
      }),
      createSession: async (_cwd: string, mcpServers: unknown, _x: unknown, meta: unknown) => {
        fake.sessions.push({ mcpServers, env: meta } as Session)

        return { sessionId: `s-${fake.sessions.length}` }
      },
      prompt: async (
        _id: string,
        text: string,
        _onUpdate: unknown,
        _x: unknown,
        permission: (
          request: OpenAbPermissionRequest,
        ) => Promise<{ outcome: { optionId?: string } }>,
      ) => {
        fake.prompts.push(text)
        const bearer = fake.sessions.at(-1)!.mcpServers[0]!.headers[0]!.value.replace('Bearer ', '')
        const ask = async (name: string) =>
          (
            await permission({
              toolCall: { name, title: name },
              options: [
                { optionId: 'yes', kind: 'allow_once', name: 'Allow' },
                { optionId: 'no', kind: 'reject_once', name: 'Reject' },
              ],
            } as never)
          ).outcome.optionId

        await fake.act(bearer, ask)

        return { stopReason: 'end_turn' }
      },
      cancel: () => {},
      closeSession: async () => {},
      close: () => {},
    }),
  } as never
}

const fake = (act: Fake['act'] = async () => {}): Fake => ({
  starts: 0,
  sessions: [],
  prompts: [],
  act,
})
const ownerNotices = async () =>
  (await agentMessages().find({ sessionId: 'bot' }).toArray()).map(
    (row) => (row as { parts: { text: string }[] }).parts[0]!.text,
  )

beforeEach(async () => {
  memory = withIndexes(portabilityDb())
  posts = 0
  config.mexericaPublicBots.enabled = true
  await seed('bot', 'owner', { avatar: 'codaba', public: true })
  await seed('mate-chat', 'mate', { kind: 'channel', group: true, agentSessionIds: [] })
  await say('before the Bot came', new Date(Date.now() - 60_000))
  await addChannelAgent('mate-chat', 'bot', 'mate')
  await Bun.sleep(2)
})

afterEach(() => {
  config.mexericaPublicBots.enabled = savedEnabled
})

test('a guest turn runs in a new session with only the guest MCP, and sees only its spans', async () => {
  await say('Can you summarise the plan?')
  const turn = fake()

  await runGuestTurns(job, settings, runtime(turn))

  expect(turn.sessions).toHaveLength(1)
  expect(turn.sessions[0]!.env).toEqual({ env: { MEXERICA_GUEST_TURN: '1' } })
  expect(turn.sessions[0]!.mcpServers.map((server) => [server.name, server.url])).toEqual([
    ['mexerica-guest', settings.guestTurnMcpUrl],
  ])
  expect(turn.prompts[0]).toContain('Can you summarise the plan?')
  expect(turn.prompts[0]).not.toContain('before the Bot came')
})

test('the guest turn may only reply and react in its chat; everything else is denied', async () => {
  await say('Hello Bot')
  const answers: Record<string, string | undefined> = {}
  const turn = fake(async (bearer, ask) => {
    for (const name of [
      'mcp__mexerica-guest__reply',
      'mcp__mexerica-guest__react',
      'Bash',
      'Read',
      'mcp__mexerica-whatsapp__whatsapp_reply',
      'mcp__nuphos__channel_post',
    ])
      answers[name] = await ask(name)
    const mcp = (await guestTurnMcp(bearer))!

    await mcp.tools.reply!({ text: 'Hi Tom!', replyTo: 1 })
    await mcp.tools.react!({ messageId: 'post-1', emoji: '👍', action: 'add' })
    // A post from before the Bot came reads as missing.
    expect(
      JSON.stringify(await mcp.tools.react!({ messageId: 'post-0', emoji: '👍', action: 'add' })),
    ).toContain('No post with that messageId')
    // Nor can it answer one, which would quote it.
    expect(
      JSON.stringify(await mcp.tools.reply!({ text: 'Quoting the past', replyTo: 0 })),
    ).toContain('No post with that index')
  })

  await runGuestTurns(job, settings, runtime(turn))

  expect(answers).toEqual({
    'mcp__mexerica-guest__reply': 'yes',
    'mcp__mexerica-guest__react': 'yes',
    Bash: 'no',
    Read: 'no',
    'mcp__mexerica-whatsapp__whatsapp_reply': 'no',
    mcp__nuphos__channel_post: 'no',
  })
  const rows = await agentMessages().find({ sessionId: 'mate-chat' }).toArray()
  const reply = rows.find(
    (row) => (row as { parts: { text: string }[] }).parts[0]?.text === 'Hi Tom!',
  )

  expect(reply?.metadata).toMatchObject({ sender: { type: 'agent', id: 'bot' } })
  expect(rows.find((row) => row.messageId === 'post-1')?.reactions).toHaveLength(1)
  expect(JSON.stringify(rows)).not.toContain('Quoting the past')
})

test('the credential stops working once the turn ends', async () => {
  await say('Hello')
  let bearer = ''
  const turn = fake(async (given) => {
    bearer = given
    expect(await guestTurnMcp(given)).not.toBeNull()
  })

  await runGuestTurns(job, settings, runtime(turn))
  expect(bearer).not.toBe('')
  expect(await guestTurnMcp(bearer)).toBeNull()
})

test('a runtime without the guest profile gets no credential nor post, and its owner is told once', async () => {
  await say('Hello')
  const turn = fake()
  const old = runtime(turn, 'claude-agent-acp@0.74.0+mexerica-whatsapp-turn.1')

  await runGuestTurns(job, settings, old)
  await say('Hello again')
  await runGuestTurns(job, settings, old)

  expect(turn.sessions).toHaveLength(0)
  expect(turn.prompts).toHaveLength(0)
  const notices = await ownerNotices()

  expect(notices).toHaveLength(1)
  expect(notices[0]).toContain('needs an update')
})

test('a Bot runs at most the daily limit of guest turns, and its owner is told once', async () => {
  const turn = fake()

  for (const text of ['one', 'two', 'three', 'four']) {
    await say(text)
    await runGuestTurns(job, { ...settings, dailyTurns: 2 }, runtime(turn))
  }

  expect(turn.prompts).toHaveLength(2)
  // At its limit, no runtime is started at all.
  expect(turn.starts).toBe(2)
  const notices = await ownerNotices()

  expect(notices).toHaveLength(1)
  expect(notices[0]).toContain('limit of 2')
})

test('with no daily turns or no MCP address, a guest Bot never runs', async () => {
  await say('Hello')
  const turn = fake()

  await runGuestTurns(job, { ...settings, dailyTurns: 0 }, runtime(turn))
  await runGuestTurns(job, { ...settings, guestTurnMcpUrl: undefined }, runtime(turn))
  await runGuestTurns(
    job,
    { ...settings, guestTurnMcpUrl: 'http://plain.example/mcp' },
    runtime(turn),
  )
  expect(turn.sessions).toHaveLength(0)
})

test('a post while the guest turn runs gets one more turn after it, never a second at once', async () => {
  await say('first')
  let running = 0
  let most = 0
  let nested: Promise<void> | undefined
  const turn = fake(async () => {
    running++
    most = Math.max(most, running)
    if (!nested) {
      await say('second')
      nested = runGuestTurns(job, settings, runtime(turn))
      await nested
    }
    running--
  })

  await runGuestTurns(job, settings, runtime(turn))

  expect(most).toBe(1)
  expect(turn.prompts).toHaveLength(2)
  expect(turn.prompts[1]).toContain('second')
})

test('once the Bot is no longer public, its guest turn does nothing', async () => {
  await say('Hello')
  await agentConversations().updateOne({ sessionId: 'bot' }, { $set: { public: false } })
  const turn = fake()

  await runGuestTurns(job, settings, runtime(turn))
  expect(turn.sessions).toHaveLength(0)
})

test('the guest MCP answers only a live turn’s bearer, and only while guest turns can run', async () => {
  const { createGuestTurnRoutes } = await import('./mcp')

  await say('Hello')
  let bearer = ''
  const turn = fake(async (given) => {
    bearer = given
    const call = (on: boolean, authorization?: string) =>
      createGuestTurnRoutes(() => on).request('/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })

    expect((await call(true, `Bearer ${given}`)).status).toBe(200)
    expect((await call(false, `Bearer ${given}`)).status).toBe(401)
    expect((await call(true, 'Bearer mxgt1.forged')).status).toBe(401)
    expect((await call(true)).status).toBe(401)
  })

  await runGuestTurns(job, settings, runtime(turn))
  expect(bearer).not.toBe('')
})

test('only its guest turn posts where the Bot is a guest; its own turns are refused at the send', async () => {
  const { guestChatHooks } = await import('./post')
  const bot = { sessionId: 'bot', title: 'Bot' }

  await expect(guestChatHooks().post('mate-chat', bot, 'from its own turn')).rejects.toMatchObject({
    code: 'guest_chat',
  })
  await guestChatHooks().post(
    'mate-chat',
    bot,
    'from its guest turn',
    [],
    undefined,
    undefined,
    undefined,
    true,
  )

  const texts = (await agentMessages().find({ sessionId: 'mate-chat' }).toArray()).map(
    (row) => (row as { parts: { text: string }[] }).parts[0]?.text,
  )

  expect(texts).toContain('from its guest turn')
  expect(texts).not.toContain('from its own turn')
})

test('a refused runtime spends none of the day’s guest turns', async () => {
  const turn = fake()

  await say('Hello')
  await runGuestTurns(
    job,
    { ...settings, dailyTurns: 1 },
    runtime(turn, 'claude-agent-acp@0.74.0+mexerica-whatsapp-turn.1'),
  )
  await say('Hello again')
  await runGuestTurns(job, { ...settings, dailyTurns: 1 }, runtime(turn))

  expect(turn.prompts).toHaveLength(1)
})

test('its lease and its count of the day expire on their own', async () => {
  const leases: { expiresAt?: unknown }[] = []
  const turn = fake(async () => {
    leases.push(...(await memory.collection('mexerica_public_bots_turns').find({}).toArray()))
  })

  await say('Hello')
  await runGuestTurns(job, settings, runtime(turn))
  const counts = await memory.collection('mexerica_public_bots_usage').find({}).toArray()

  expect(leases).toHaveLength(1)
  expect(leases[0]!.expiresAt).toBeInstanceOf(Date)
  expect(counts.length).toBeGreaterThan(0)
  for (const count of counts) expect(count.expiresAt).toBeInstanceOf(Date)
})

test('its reply wakes the chat’s other agents once the guest turn ends, and no reply wakes none', async () => {
  const { guestChatHooks, installGuestChat } = await import('./post')
  const real = guestChatHooks()
  const woken: string[] = []

  installGuestChat({
    ...real,
    wake: async (channel, author) => {
      woken.push(`${channel.sessionId} ${author}`)
    },
  })
  try {
    await say('Hello')
    await runGuestTurns(
      job,
      settings,
      runtime(
        fake(async (bearer) => {
          await (await guestTurnMcp(bearer))!.tools.reply!({ text: 'Hi Tom!' })
          expect(woken).toEqual([])
        }),
      ),
    )
    expect(woken).toEqual(['mate-chat bot'])
    await say('Thanks')
    await runGuestTurns(job, settings, runtime(fake()))
    expect(woken).toEqual(['mate-chat bot'])
  } finally {
    installGuestChat(real)
  }
})

test('a guest turn sees extracted document summaries for uploaded files without waking a runtime', async () => {
  const { ObjectId } = await import('mongodb')
  const groupId = new ObjectId()
  const itemId = new ObjectId()

  await memory.collection('file_transfer_items').insertOne({
    _id: itemId,
    groupId,
    teamId: new ObjectId('64b000000000000000000001'),
    fileName: 'brief.pdf',
    status: 'ready',
  } as never)

  const gid = groupId.toHexString()
  const tid = '64b000000000000000000001'

  await seed('team-chat', 'mate', {
    kind: 'channel',
    teamId: tid,
    agentSessionIds: ['bot'],
    guestAgentIds: ['bot'],
    guestSpans: [{ agentSessionId: 'bot', from: new Date(0) }],
  })
  await seed('bot', 'owner', {
    teamId: tid,
    publicBot: { enabled: true },
  })
  await memory.collection('mexerica_doc_texts').insertOne({
    _id: new ObjectId(),
    teamId: tid,
    docHash: 'guest-doc-hash',
    groupId: gid,
    itemId: itemId.toHexString(),
    fileName: 'brief.pdf',
    byteSize: 120,
    kind: 'pdf',
    status: 'ok',
    note: '',
    segments: [{ index: 1, label: 'Page 1', text: 'Quarterly goal: 99.9% uptime', charCount: 29 }],
    segmentCount: 1,
    totalChars: 29,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  } as never)

  // Verify resolveChannelDocuments resolves cached doc text without runtime/S3
  const { resolveChannelDocuments } = await import('@/mexerica/doctext/turn-attachments')
  const resolved = await resolveChannelDocuments({
    teamId: tid,
    sessionId: 'bot',
    groupId: gid,
    items: [
      {
        _id: itemId,
        groupId,
        teamId: new ObjectId(tid),
        fileName: 'brief.pdf',
        declaredSize: 120,
        contentType: 'application/pdf',
        storageProvider: 's3',
        bucket: 'b',
        region: 'r',
        objectKey: 'k',
        status: 'ready',
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      },
    ],
  })

  expect(resolved).toHaveLength(1)
  expect(resolved[0]?.previewText).toContain('Quarterly goal: 99.9% uptime')
})
