import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

/** Like Mongo, `$currentDate` takes the time the write is applied. */
function currentDate(mutation: Record<string, any>) {
  const { $currentDate, ...rest } = mutation

  if (!$currentDate) return mutation
  const now = Object.fromEntries(Object.keys($currentDate).map((key) => [key, new Date()]))

  return { ...rest, $set: { ...rest.$set, ...now } }
}

function withDbClock(db: ReturnType<typeof portabilityDb>) {
  return {
    ...db,
    collection: (name: string) => {
      const real = db.collection(name)

      return {
        ...real,
        updateOne: (...[query, mutation, options]: Parameters<typeof real.updateOne>) =>
          real.updateOne(query, currentDate(mutation), options),
      }
    },
  } as ReturnType<typeof portabilityDb>
}

let memory = withDbClock(portabilityDb())

useDb({ db: () => memory })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  getTeamMembers: async () =>
    [
      { id: 'owner', name: 'Olive', email: 'olive@example.com', avatarURL: '' },
      { id: 'mate', name: 'Tom', email: 'tom@example.com', avatarURL: '' },
    ] as never,
})

const { botGuestChatMessages, botGuestChats } = await import('@/lib/agent/bot-guest-chats')
const { addChannelAgent, readChannelMessages, removeChannelAgent } =
  await import('@/lib/agent/db/channels')
const { guestChat, mayAddChannelAgent } = await import('@/lib/agent/db/bot-guests')
const { readAsBot } = await import('@/routes/agent/routes-channels-bot')
const { agentConversations, agentMessages } = await import('@/lib/agent/db/shared')
const { nextSweepCycle } = await import('./public-bots-state')
const { dropGuestBotsWhileOff, publicBotsOffSince, sweepPublicBots } =
  await import('./public-bots-sweep')
const { postAsAgent } = await import('@/lib/agent/channel-chat')
const { remindUnanswered } = await import('@/lib/agent/channel-unanswered')
const { channelNoticeSender, withChannelPosts } = await import('@/lib/agent/channel-wake')
const { reactionToolModule } = await import('@/lib/claude-code-preview/preview-tools/reactions')
const { memberChannel, speakerIn } =
  await import('@/lib/claude-code-preview/preview-tools/channel-members')

const saved = config.mexericaPublicBots.enabled

async function seed(sessionId: string, userId: string, extra: Record<string, unknown> = {}) {
  await agentConversations().insertOne({
    _id: sessionId as never,
    sessionId,
    userId,
    teamId: 'team',
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

async function post(sessionId: string, index: number, text: string) {
  await agentMessages().insertOne({
    sessionId,
    userId: 'mate',
    index,
    role: 'user',
    parts: [{ type: 'text', text }],
    createdAt: new Date(),
  } as never)
  await agentConversations().updateOne({ sessionId }, { $max: { messageCount: index + 1 } })
}

const at = (minute: number) => setSystemTime(new Date(Date.UTC(2026, 0, 1, 0, minute)))
const chat = (sessionId: string) => agentConversations().findOne({ sessionId })
const readable = async (chatId: string) =>
  (await botGuestChatMessages('bot', 'owner', 'team', chatId))?.map((one) => one.text)

beforeEach(async () => {
  memory = withDbClock(portabilityDb())
  config.mexericaPublicBots.enabled = true
  at(0)
  await seed('bot', 'owner', { avatar: 'codaba', public: true })
  await seed('mate-group', 'mate', { kind: 'channel', group: true, agentSessionIds: [] })
  await seed('shared-group', 'mate', {
    kind: 'channel',
    group: true,
    agentSessionIds: [],
    participantIds: ['owner'],
  })
  await addChannelAgent('mate-group', 'bot', 'mate')
  await addChannelAgent('shared-group', 'bot', 'mate')
  await agentConversations().updateOne(
    { sessionId: 'mate-group' },
    { $set: { leadAgentSessionId: 'bot' } },
  )
  at(1)
  await post('mate-group', 0, 'while public')
})

afterEach(() => {
  config.mexericaPublicBots.enabled = saved
  setSystemTime()
})

test('off, the owner reads no chat a teammate brought the Bot into, open spans included', async () => {
  config.mexericaPublicBots.enabled = false

  await expect(botGuestChats('bot', 'owner', 'team')).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
  await expect(botGuestChatMessages('bot', 'owner', 'team', 'mate-group')).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
})

test('on, the sweep leaves every chat as it is', async () => {
  expect(await dropGuestBotsWhileOff(new Date())).toBe(0)
  expect((await chat('mate-group'))?.agentSessionIds).toEqual(['bot'])
  expect(await readable('mate-group')).toEqual(['while public'])
})

test('off, the sweep takes the Bot out of chats without its owner, readable only until the server started', async () => {
  config.mexericaPublicBots.enabled = false
  // The server starts with public Bots off; posts land before the sweep runs.
  at(2)
  const offSince = new Date()

  at(3)
  await post('mate-group', 1, 'after start, before the sweep')
  at(4)

  expect(await dropGuestBotsWhileOff(offSince)).toBe(1)
  const group = await chat('mate-group')

  expect(group?.agentSessionIds).toEqual([])
  expect(group?.guestAgentIds).toEqual([])
  expect(group?.leadAgentSessionId).toBeUndefined()
  expect(group?.guestSpans?.[0]?.to).toEqual(offSince)
  // Its owner is in this one: the Bot stays, but what its owner may read there ends too.
  expect((await chat('shared-group'))?.agentSessionIds).toEqual(['bot'])
  expect((await chat('shared-group'))?.guestSpans?.[0]?.to).toEqual(offSince)

  // Turned on again, nothing posted since the server started off is read.
  at(5)
  await post('mate-group', 2, 'after the sweep')
  config.mexericaPublicBots.enabled = true
  expect(await readable('mate-group')).toEqual(['while public'])
})

test('off, a span that closed after the server started ends when it started', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const offSince = new Date()

  at(3)
  await post('mate-group', 1, 'after start')
  await agentConversations().updateOne(
    { sessionId: 'mate-group' },
    {
      $set: { 'guestSpans.0.to': new Date(), agentSessionIds: [], guestAgentIds: [] },
      $unset: { leadAgentSessionId: '' },
    },
  )

  expect(await dropGuestBotsWhileOff(offSince)).toBe(0)
  expect((await chat('mate-group'))?.guestSpans?.[0]?.to).toEqual(offSince)
  config.mexericaPublicBots.enabled = true
  expect(await readable('mate-group')).toEqual(['while public'])
})

const BOT = { sessionId: 'bot', title: 'bot' }
const AS_BOT = { sessionId: 'bot', teamId: 'team' } as never
const posts = (chatId: string) => agentMessages().countDocuments({ sessionId: chatId })

test('off, the Bot posts nothing where it is only a guest, before any sweep', async () => {
  config.mexericaPublicBots.enabled = false
  const before = await posts('mate-group')

  expect((await chat('mate-group'))?.guestAgentIds).toEqual(['bot'])
  await expect(postAsAgent('mate-group', BOT, 'hello')).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
  await expect(speakerIn(AS_BOT, 'mate-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })
  expect(await posts('mate-group')).toBe(before)
  // Nor where its owner is, until they add it themselves.
  await expect(speakerIn(AS_BOT, 'shared-group')).rejects.toMatchObject({ code: 'guest_chat' })
  await addChannelAgent('shared-group', 'bot', 'owner')
  expect((await speakerIn(AS_BOT, 'shared-group')).channel.sessionId).toBe('shared-group')
})

test('on, its own turns still stay out of where a teammate brought it; only its guest turn speaks there', async () => {
  await expect(speakerIn(AS_BOT, 'mate-group')).rejects.toMatchObject({ code: 'guest_chat' })
  await expect(memberChannel(AS_BOT, 'mate-group')).rejects.toMatchObject({ code: 'guest_chat' })
  const uuidChat = '00000000-0000-4000-8000-000000000001'

  await seed(uuidChat, 'mate', { kind: 'channel', group: true, agentSessionIds: [] })
  await addChannelAgent(uuidChat, 'bot', 'mate')
  const reacted = await reactionToolModule().handlers(AS_BOT).message_react!({
    label: 'React',
    channelId: uuidChat,
    messageId: 'm',
    emoji: '👍',
    action: 'add',
  })

  expect(JSON.stringify(reacted)).toContain('only in its guest turn')
})

test('on, a notice for a chat it is only a guest in brings its own turn nothing, however old', async () => {
  await post('mate-group', 1, 'a teammate asks')
  await post('shared-group', 1, 'its owner asks')
  expect(await queued('mate-group')).toBe('')
  expect(await queued('shared-group')).toBe('')
  await addChannelAgent('shared-group', 'bot', 'owner')
  expect(await queued('shared-group')).toContain('its owner asks')
})

test('off, a Bot whose owner leaves the chat later reads nothing there and leaves on the next sweep', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const offSince = new Date()

  expect(await dropGuestBotsWhileOff(offSince)).toBe(1)
  // Still in, but silent: a teammate brought it, whoever else is there.
  expect((await chat('shared-group'))?.agentSessionIds).toEqual(['bot'])
  await expect(memberChannel(AS_BOT, 'shared-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })
  at(3)
  await agentConversations().updateOne(
    { sessionId: 'shared-group' },
    { $set: { participantIds: [] } },
  )
  await post('shared-group', 0, 'after its owner left')
  await expect(memberChannel(AS_BOT, 'shared-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })

  at(4)
  expect(await dropGuestBotsWhileOff(offSince)).toBe(1)
  expect((await chat('shared-group'))?.agentSessionIds).toEqual([])
  config.mexericaPublicBots.enabled = true
  expect(await readable('shared-group')).toEqual([])
})

const offState = () =>
  memory.collection('mexerica_public_bots_state').findOne({ _id: 'off' }) as Promise<{
    since: Date
  } | null>

test('off, a restart or a failed sweep keeps the time public Bots first went off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const first = new Date()

  await sweepPublicBots(first)
  expect((await offState())?.since).toEqual(first)

  // The first server stops; a later one sweeps from the earlier time.
  at(3)
  await post('shared-group', 0, 'between the two starts')
  await agentConversations().updateOne(
    { sessionId: 'shared-group' },
    { $set: { participantIds: [] } },
  )
  at(4)
  await sweepPublicBots(new Date())
  expect((await offState())?.since).toEqual(first)
  expect((await chat('shared-group'))?.guestSpans?.[0]?.to).toEqual(first)
  config.mexericaPublicBots.enabled = true
  expect(await readable('shared-group')).toEqual([])
})

test('off, the sweep still runs from that time after a pass that failed', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const started = new Date()
  const healthy = memory

  memory = {
    collection: (name: string) => {
      if (name === 'agent_conversations') throw new Error('mongo down')

      return healthy.collection(name)
    },
  } as typeof memory
  await expect(sweepPublicBots(started)).rejects.toThrow('mongo down')
  memory = healthy

  at(3)
  await post('mate-group', 1, 'while the sweep failed')
  at(8)
  expect(await sweepPublicBots(started)).toBe(1)
  expect((await chat('mate-group'))?.guestSpans?.[0]?.to).toEqual(started)
  config.mexericaPublicBots.enabled = true
  expect(await readable('mate-group')).toEqual(['while public'])
})

test('off, a guest another server still on let in later is taken out with nothing to read', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const started = new Date()

  await sweepPublicBots(started)
  // A server still running with public Bots on brings the Bot in again.
  at(3)
  config.mexericaPublicBots.enabled = true
  await addChannelAgent('mate-group', 'bot', 'mate')
  config.mexericaPublicBots.enabled = false
  at(4)
  await post('mate-group', 1, 'let in by the old server')

  at(8)
  expect(await sweepPublicBots(started)).toBe(1)
  const late = (await chat('mate-group'))?.guestSpans?.[1]

  expect(late?.to).toEqual(late?.from)
  config.mexericaPublicBots.enabled = true
  expect(await readable('mate-group')).toEqual(['while public'])
})

test('on, the sweep forgets when public Bots were off', async () => {
  config.mexericaPublicBots.enabled = false
  await sweepPublicBots(new Date())
  expect(await offState()).not.toBeNull()

  config.mexericaPublicBots.enabled = true
  expect(await sweepPublicBots(new Date())).toBe(0)
  expect(await offState()).toBeNull()
})

test('turned on before any sweep closed a span, its owner reads only until public Bots went off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')

  config.mexericaPublicBots.enabled = true
  expect((await chat('mate-group'))?.guestSpans?.[0]?.to).toBeUndefined()
  expect(await readable('mate-group')).toEqual(['while public'])
})

test('on, the sweep ends every span at the time public Bots went off, then opens new ones and forgets it', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const off = new Date()

  await publicBotsOffSince(off)
  at(3)
  await post('mate-group', 1, 'while off, never swept')

  config.mexericaPublicBots.enabled = true
  at(5)
  expect(await sweepPublicBots(new Date())).toBe(0)
  expect(await offState()).toBeNull()
  expect((await chat('mate-group'))?.guestSpans?.[0]?.to).toEqual(off)
  at(6)
  await post('mate-group', 2, 'back on')
  expect(await readable('mate-group')).toEqual(['while public', 'back on'])
})

test('a span a server still on opened while public Bots were off never shows what was posted then', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  await seed('late-group', 'mate', { kind: 'channel', group: true, agentSessionIds: [] })
  // A server still on in a gradual deploy lets the Bot in after public Bots went off.
  at(3)
  config.mexericaPublicBots.enabled = true
  await addChannelAgent('late-group', 'bot', 'mate')
  config.mexericaPublicBots.enabled = false
  at(4)
  await post('late-group', 0, 'while off, let in by the old server')

  // Turned back on: before the sweep and after it, that post stays out of reach.
  config.mexericaPublicBots.enabled = true
  expect(await readable('late-group')).toEqual([])
  at(5)
  await sweepPublicBots(new Date())
  expect(await readable('late-group')).toEqual([])
  at(6)
  await post('late-group', 1, 'back on')
  expect(await readable('late-group')).toEqual(['back on'])
})

test('reading history, the guest Bot still gets nothing posted while public Bots were off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off')
  config.mexericaPublicBots.enabled = true

  const found = await chat('mate-group')
  const history = (await readChannelMessages(found!, 'bot', 'owner', false, {}, true)).messages

  expect(history.map((one) => one.text)).toEqual([
    '<channel-message>\nwhile public\n</channel-message>',
  ])
})

test('a read racing the sweep that forgets when public Bots went off still ends there', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')
  config.mexericaPublicBots.enabled = true
  at(5)

  // The sweep ends the spans and forgets the time right after the read fetched the chat.
  const healthy = memory

  memory = {
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'agent_conversations') return real

      return {
        ...real,
        findOne: async (...args: Parameters<typeof real.findOne>) => {
          const found = structuredClone(await real.findOne(...args))

          if ((args[0] as { sessionId?: string }).sessionId === 'mate-group') {
            memory = healthy
            await sweepPublicBots(new Date())
          }

          return found
        },
      }
    },
  } as typeof memory
  const read = await readable('mate-group')

  memory = healthy
  expect(await offState()).toBeNull()
  expect(read).toEqual(['while public'])
})

const botReads = async (chatId: string) => {
  const found = await chat(chatId)

  return found
    ? (await readChannelMessages(found, 'bot', 'owner', false, undefined, true)).messages.map(
        (one) => one.text,
      )
    : []
}

test('back on before any sweep, the guest Bot reads, posts and is brought in nowhere until one runs', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')
  await seed('new-group', 'mate', { kind: 'channel', group: true, agentSessionIds: [] })

  config.mexericaPublicBots.enabled = true
  await expect(memberChannel(AS_BOT, 'mate-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })
  await expect(speakerIn(AS_BOT, 'mate-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })
  await expect(postAsAgent('mate-group', BOT, 'hello')).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
  expect(await mayAddChannelAgent('bot', 'mate', 'team')).toBe(false)
  await addChannelAgent('shared-group', 'bot', 'owner')
  expect((await memberChannel(AS_BOT, 'shared-group')).channel.sessionId).toBe('shared-group')

  at(5)
  await sweepPublicBots(new Date())
  expect(await mayAddChannelAgent('bot', 'mate', 'team')).toBe(true)
  at(6)
  await post('mate-group', 2, 'back on')
  const read = await botReads('mate-group')

  expect(read.join()).toContain('back on')
  expect(read.join()).not.toContain('while off')
})

test('back on, a guest Bot taken out while off and brought in again reads nothing posted while off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  expect(await sweepPublicBots(new Date())).toBe(1)
  at(3)
  await post('mate-group', 1, 'while off, after it left')

  config.mexericaPublicBots.enabled = true
  at(4)
  await sweepPublicBots(new Date())
  await addChannelAgent('mate-group', 'bot', 'mate')
  at(5)
  await post('mate-group', 2, 'back on')
  const read = await botReads('mate-group')

  expect(read.join()).toContain('back on')
  expect(read.join()).not.toContain('while off')
})

const queued = (chatId: string) =>
  withChannelPosts('bot', 'owner', [
    {
      source: 'agent.resource',
      metadata: channelNoticeSender('team', { sessionId: chatId }, chatId),
      renderedText: 'notice',
    },
  ]).then((taken) => taken.messages.map((one) => one.renderedText).join())

test('a notice queued before public Bots went off brings nothing posted while they were', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')
  expect(await queued('mate-group')).toBe('')

  // Back on before any sweep, and taken out by one while off: still nothing.
  config.mexericaPublicBots.enabled = true
  expect(await queued('mate-group')).toBe('')
  config.mexericaPublicBots.enabled = false
  expect(await sweepPublicBots(new Date())).toBe(1)
  at(4)
  await post('mate-group', 2, 'while off, after it left')
  expect(await queued('mate-group')).toBe('')

  config.mexericaPublicBots.enabled = true
  await sweepPublicBots(new Date())
  expect(await queued('mate-group')).not.toContain('while off')
})

test('back on before any sweep, its owner sees no activity in a chat after public Bots went off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const off = new Date()

  await publicBotsOffSince(off)
  at(3)
  await agentConversations().updateOne(
    { sessionId: 'mate-group' },
    { $set: { lastActiveAt: new Date() } },
  )

  config.mexericaPublicBots.enabled = true
  const listed = await botGuestChats('bot', 'owner', 'team')

  expect(listed?.find((one) => one.sessionId === 'mate-group')?.lastActiveAt).toBe(
    off.toISOString(),
  )
})

test('a read holding the chat from before the sweep that turns public Bots back on gets nothing posted while off', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')

  config.mexericaPublicBots.enabled = true
  const before = (await chat('mate-group'))!

  at(5)
  await sweepPublicBots(new Date())
  expect(await offState()).toBeNull()
  const read = (
    await readChannelMessages(before, 'bot', 'owner', false, undefined, true)
  ).messages.map((one) => one.text)

  expect(read.join()).toContain('while public')
  expect(read.join()).not.toContain('while off')
})

test('a post landing while the sweep turns public Bots back on reaches the Bot only as its owner may read it', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')
  config.mexericaPublicBots.enabled = true
  at(5)

  // A post lands after the chat is swept, before public Bots open again.
  const healthy = memory

  memory = {
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'mexerica_public_bots_state') return real

      return {
        ...real,
        deleteOne: async (...args: Parameters<typeof real.deleteOne>) => {
          await post('mate-group', 2, 'during the release')

          return real.deleteOne(...args)
        },
      }
    },
  } as typeof memory
  await sweepPublicBots(new Date())
  memory = healthy

  const bot = (await botReads('mate-group')).join()
  const owner = await readable('mate-group')

  expect(bot).not.toContain('while off')
  for (const text of owner ?? []) expect(bot).toContain(text)
  expect(bot.includes('during the release')).toBe(Boolean(owner?.includes('during the release')))
})

const tokenReads = async (chatId: string) => {
  const vars: Record<string, unknown> = { userId: 'owner', cliToken: { teamId: 'team' } }
  const c = { get: (key: string) => vars[key], req: { param: () => chatId, query: () => '-1' } }

  return (await readAsBot(c as never, 'bot')).messages.map((one) => one.text).join()
}

test("the Bot's token reads nothing where it is only a guest, off, on or released", async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await post('mate-group', 1, 'while off, never swept')
  await expect(tokenReads('mate-group')).rejects.toMatchObject({ code: 'guest_chat' })

  config.mexericaPublicBots.enabled = true
  await expect(tokenReads('mate-group')).rejects.toMatchObject({ code: 'guest_chat' })
  at(5)
  await sweepPublicBots(new Date())
  at(6)
  await post('mate-group', 2, 'back on')
  await expect(tokenReads('mate-group')).rejects.toMatchObject({ code: 'guest_chat' })
  await expect(tokenReads('shared-group')).rejects.toMatchObject({ code: 'guest_chat' })
  await addChannelAgent('shared-group', 'bot', 'owner')
  expect(await tokenReads('shared-group')).toBeString()
})

test('a guest taken out while the sweep turns public Bots back on gets no span reopened', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  at(5)

  // Its teammate takes it out after the sweep read the chat, before it wrote it.
  const healthy = memory
  let taken = false

  memory = {
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'agent_conversations') return real

      return {
        ...real,
        // As from Mongo, what the sweep reads is a copy.
        find: (...args: Parameters<typeof real.find>) => {
          const cursor = real.find(...args)

          return { ...cursor, toArray: async () => structuredClone(await cursor.toArray()) }
        },
        updateOne: async (...args: Parameters<typeof real.updateOne>) => {
          if (!taken && (args[0] as { sessionId?: string }).sessionId === 'mate-group') {
            taken = true
            await removeChannelAgent('mate-group', 'bot')
          }

          return real.updateOne(...args)
        },
      }
    },
  } as typeof memory
  await sweepPublicBots(new Date())
  memory = healthy

  expect(taken).toBe(true)
  expect((await chat('mate-group'))?.guestSpans?.every((span) => span.to)).toBe(true)
  expect(await offState()).toBeNull()
})

test('off, a Bot whose owner joins the chat while the sweep runs stays in it', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const healthy = memory
  let joined = false

  memory = {
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'agent_conversations') return real

      return {
        ...real,
        find: (...args: Parameters<typeof real.find>) => {
          const cursor = real.find(...args)

          return { ...cursor, toArray: async () => structuredClone(await cursor.toArray()) }
        },
        updateOne: async (...args: Parameters<typeof real.updateOne>) => {
          if (!joined && (args[0] as { sessionId?: string }).sessionId === 'mate-group') {
            joined = true
            await real.updateOne(
              { sessionId: 'mate-group' },
              { $set: { participantIds: ['owner'] } },
            )
          }

          return real.updateOne(...args)
        },
      }
    },
  } as typeof memory
  await dropGuestBotsWhileOff(new Date())
  memory = healthy

  expect(joined).toBe(true)
  expect((await chat('mate-group'))?.agentSessionIds).toEqual(['bot'])
  await dropGuestBotsWhileOff(new Date())
  expect((await chat('mate-group'))?.agentSessionIds).toEqual(['bot'])
})

test('back on, a quote of a post made while off reaches the guest Bot without its words', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  at(3)
  await agentMessages().insertOne({
    sessionId: 'mate-group',
    userId: 'mate',
    index: 1,
    messageId: 'hidden-post',
    role: 'user',
    parts: [{ type: 'text', text: 'while off, never swept' }],
    createdAt: new Date(),
  } as never)

  config.mexericaPublicBots.enabled = true
  at(5)
  await sweepPublicBots(new Date())
  at(6)
  const quoting = (id: string, text: string) => ({
    version: 1,
    source: 'nuphos',
    sentAt: new Date().toISOString(),
    sender: { type: 'user', id: 'mate', displayName: 'Tom' },
    replyTo: { id, authorName: 'Tom', text },
  })

  await agentMessages().insertOne({
    sessionId: 'mate-group',
    userId: 'mate',
    index: 2,
    messageId: 'quoting-post',
    role: 'user',
    parts: [{ type: 'text', text: 'back on' }],
    metadata: quoting('hidden-post', 'while off, never swept'),
    createdAt: new Date(),
  } as never)
  await agentMessages().insertOne({
    sessionId: 'mate-group',
    userId: 'mate',
    index: 3,
    messageId: 'quoting-again',
    role: 'user',
    parts: [{ type: 'text', text: 'and again' }],
    metadata: quoting('quoting-post', 'back on'),
    createdAt: new Date(),
  } as never)
  await agentConversations().updateOne({ sessionId: 'mate-group' }, { $set: { messageCount: 4 } })
  const found = (await chat('mate-group'))!
  const quotes = (
    await readChannelMessages(found, 'bot', 'owner', false, undefined, true)
  ).messages.map((one) => (one as { replyTo?: string }).replyTo ?? '')

  expect(quotes.join()).not.toContain('while off')
  expect(quotes.join()).toContain('Message unavailable')
  expect(quotes.join()).toContain('Tom: back on')
})

test('a post made after the sweep cut the chats, before public Bots were released, is never readable', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  at(5)

  // A post lands right before the sweep lets guests in again.
  const healthy = memory
  let posted = false
  const postFirst = async () => {
    if (posted) return
    posted = true
    await post('mate-group', 1, 'under the lock')
  }

  memory = {
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'mexerica_public_bots_state') return real

      return {
        ...real,
        updateOne: async (...args: Parameters<typeof real.updateOne>) => {
          await postFirst()

          return real.updateOne(...args)
        },
        deleteOne: async (...args: Parameters<typeof real.deleteOne>) => {
          await postFirst()

          return real.deleteOne(...args)
        },
      }
    },
  } as typeof memory
  await sweepPublicBots(new Date())
  memory = healthy
  expect(await offState()).toBeNull()
  at(6)
  await post('mate-group', 2, 'released')

  const found = (await chat('mate-group'))!
  const history = (await readChannelMessages(found, 'bot', 'owner', true, {}, true)).messages
    .map((one) => one.text)
    .join()

  expect(posted).toBe(true)
  expect(await readable('mate-group')).toEqual(['while public', 'released'])
  expect((await botReads('mate-group')).join()).not.toContain('under the lock')
  expect(history).toContain('released')
  expect(history).not.toContain('under the lock')
})

test('turned off again before the release finished, guests stay shut until a new one', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  const since = await publicBotsOffSince(new Date())

  await memory
    .collection('mexerica_public_bots_state')
    .updateOne({ _id: 'off' }, { $set: { releasedAt: new Date() } })
  at(3)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true

  expect((await offState())?.since).toEqual(since)
  await expect(memberChannel(AS_BOT, 'mate-group')).rejects.toMatchObject({
    code: 'guest_chat',
  })
})

const opensSpan = (mutation: Record<string, any>) =>
  Boolean(mutation.$set?.guestSpans?.some((span: { to?: Date }) => !span.to))
const notesRelease = (mutation: Record<string, any>) =>
  !mutation.$unset && JSON.stringify(mutation).includes('releasedAt')

test('a post made while the database is still writing the release is never readable', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  setSystemTime()

  // The release reaches the database late, and a post lands before it does.
  const healthy = memory
  let posted = false

  memory = {
    ...healthy,
    collection: (name: string) => {
      const real = healthy.collection(name)

      return {
        ...real,
        updateOne: async (...[query, mutation, options]: Parameters<typeof real.updateOne>) => {
          if (!posted && notesRelease(mutation)) {
            posted = true
            await Bun.sleep(5)
            await post('mate-group', 1, 'under the lock')
            await Bun.sleep(5)
          }

          return real.updateOne(query, mutation, options)
        },
      }
    },
  } as typeof memory
  await sweepPublicBots(new Date())
  memory = healthy
  expect(posted).toBe(true)
  expect(await offState()).toBeNull()
  await Bun.sleep(5)
  await post('mate-group', 2, 'released')

  const found = (await chat('mate-group'))!
  const history = (await readChannelMessages(found, 'bot', 'owner', true, {}, true)).messages
    .map((one) => one.text)
    .join()

  expect(await readable('mate-group')).toEqual(['while public', 'released'])
  expect((await botReads('mate-group')).join()).not.toContain('under the lock')
  expect(history).toContain('released')
  expect(history).not.toContain('under the lock')
})

test('a release from an earlier cycle opens nothing after public Bots went off and on again', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  setSystemTime()

  // The first release stalls right before it opens a span, until the next one notes its own.
  const healthy = memory
  let reached!: () => void
  const atStaleWrite = new Promise<void>((resolve) => {
    reached = resolve
  })
  let resume!: () => void
  const staleMayWrite = new Promise<void>((resolve) => {
    resume = resolve
  })
  let held = false
  let stale: Promise<unknown> | undefined

  memory = {
    ...healthy,
    collection: (name: string) => {
      const real = healthy.collection(name)

      return {
        ...real,
        updateOne: async (...[query, mutation, options]: Parameters<typeof real.updateOne>) => {
          if (!held && opensSpan(mutation)) {
            held = true
            reached()
            await staleMayWrite
          } else if (held && stale && notesRelease(mutation)) {
            resume()
            await stale
            stale = undefined
          }

          return real.updateOne(query, mutation, options)
        },
      }
    },
  } as typeof memory
  stale = sweepPublicBots(new Date()).catch(() => 'refused')
  await atStaleWrite
  config.mexericaPublicBots.enabled = false
  await publicBotsOffSince(new Date())
  await Bun.sleep(5)
  await post('mate-group', 1, 'while off again')
  await Bun.sleep(5)
  config.mexericaPublicBots.enabled = true
  await sweepPublicBots(new Date())
  memory = healthy
  expect(stale).toBeUndefined()
  expect(await offState()).toBeNull()
  await Bun.sleep(5)
  await post('mate-group', 2, 'released')

  expect(await readable('mate-group')).toEqual(['while public', 'released'])
  expect((await botReads('mate-group')).join()).not.toContain('while off again')
})

test('a post made under the lock on a server whose clock runs ahead is never readable', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  setSystemTime()

  // Another server, an hour ahead, stores a post right before the release.
  const healthy = memory
  let posted = false

  memory = {
    ...healthy,
    collection: (name: string) => {
      const real = healthy.collection(name)

      return {
        ...real,
        updateOne: async (...[query, mutation, options]: Parameters<typeof real.updateOne>) => {
          if (!posted && notesRelease(mutation)) {
            posted = true
            setSystemTime(new Date(Date.now() + 60 * 60_000))
            await post('mate-group', 1, 'clock ahead')
            setSystemTime()
          }

          return real.updateOne(query, mutation, options)
        },
      }
    },
  } as typeof memory
  await sweepPublicBots(new Date())
  memory = healthy
  expect(posted).toBe(true)
  expect(await offState()).toBeNull()
  await post('mate-group', 2, 'released')
  // A post the chat never numbered stays out too.
  await agentMessages().insertOne({
    sessionId: 'mate-group',
    userId: 'mate',
    role: 'user',
    parts: [{ type: 'text', text: 'unnumbered' }],
    createdAt: new Date(),
  } as never)

  const found = (await chat('mate-group'))!
  const history = (await readChannelMessages(found, 'bot', 'owner', true, {}, true)).messages
    .map((one) => one.text)
    .join()

  expect(await readable('mate-group')).toEqual(['while public', 'released'])
  expect((await botReads('mate-group')).join()).not.toContain('clock ahead')
  expect((await botReads('mate-group')).join()).not.toContain('unnumbered')
  expect(history).toContain('released')
  expect(history).not.toContain('clock ahead')
})

test('a release noted without a cycle starts again in one and finishes', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  await memory
    .collection('mexerica_public_bots_state')
    .updateOne({ _id: 'off' }, { $set: { releasedAt: new Date() } })
  at(3)
  await post('mate-group', 1, 'while off')
  config.mexericaPublicBots.enabled = true
  at(5)
  await sweepPublicBots(new Date())
  expect(await offState()).toBeNull()
  at(6)
  await post('mate-group', 2, 'released')

  expect(await readable('mate-group')).toEqual(['while public', 'released'])
})

test('a noted release a newer cycle overtook is undone, and the next sweep finishes in a new one', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  at(5)
  await memory
    .collection('mexerica_public_bots_state')
    .updateOne({ _id: 'off' }, { $set: { cycle: await nextSweepCycle(), releasedAt: new Date() } })
  // A pass of a server still off wrote the chat in a later cycle.
  const newer = await nextSweepCycle()

  await agentConversations().updateOne({ sessionId: 'mate-group' }, { $set: { guestCycle: newer } })

  await expect(sweepPublicBots(new Date())).rejects.toThrow()
  expect((await offState()) as { cycle?: number } | null).not.toHaveProperty('cycle')
  at(6)
  await sweepPublicBots(new Date())
  expect(await offState()).toBeNull()
  at(7)
  await post('mate-group', 2, 'released')

  expect(await readable('mate-group')).toContain('released')
})

test('chats that keep changing hold the release, and a later sweep finishes it', async () => {
  config.mexericaPublicBots.enabled = false
  at(2)
  await publicBotsOffSince(new Date())
  config.mexericaPublicBots.enabled = true
  at(5)
  const healthy = memory

  memory = {
    ...healthy,
    collection: (name: string) => {
      const real = healthy.collection(name)

      if (name !== 'agent_conversations') return real

      return { ...real, updateOne: async () => ({ matchedCount: 0, modifiedCount: 0 }) }
    },
  } as typeof memory
  await expect(sweepPublicBots(new Date())).rejects.toThrow()
  memory = healthy
  expect(await offState()).not.toBeNull()
  await sweepPublicBots(new Date())

  expect(await offState()).toBeNull()
})

test('its own session reads nothing of a chat whose owner left after the check, before the read', async () => {
  // Its owner added it too, so its own turns go there while they are.
  await addChannelAgent('shared-group', 'bot', 'owner')
  await post('shared-group', 1, 'said with its owner there')
  const checked = (await chat('shared-group'))!

  expect(guestChat(checked, 'bot', 'owner')).toBe(false)
  await agentConversations().updateOne(
    { sessionId: 'shared-group' },
    { $set: { participantIds: [] } },
  )
  await post('shared-group', 2, 'said once its owner left')
  const read = await readChannelMessages(checked, 'bot', 'owner', true)

  expect(read.messages).toEqual([])
  expect(read.sharedInstructions).toBeUndefined()
  expect(await queued('shared-group')).toBe('')
})

test('its own turn is never reminded of a guest chat’s unanswered post', async () => {
  const started: unknown[] = []
  const notice = {
    id: 'n',
    source: 'agent.resource' as const,
    metadata: channelNoticeSender('team', { sessionId: 'mate-group' }, 'mate-group'),
  }

  await agentMessages().insertOne({
    sessionId: 'mate-group',
    userId: 'mate',
    index: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'a teammate asks' }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: 'mate', displayName: 'Tom' },
      source: 'nuphos',
      sentAt: new Date().toISOString(),
    },
  } as never)
  await agentConversations().updateOne(
    { sessionId: 'mate-group' },
    { $set: { 'agentReadIndex.bot': 1, messageCount: 2 } },
  )
  await remindUnanswered((await chat('bot'))!, [notice], 'stop', async (...args) => {
    started.push(args)

    return { status: 'started', run: Promise.resolve(undefined) } as never
  })
  expect(started).toEqual([])
})
