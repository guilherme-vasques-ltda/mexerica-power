// Who may ask for the owner's Chrome, against a real MongoDB. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { channelNotice } from '@/lib/agent/db/channel-notes'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { createReminder, reminders } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { withAskedBy } from '@/mexerica/own-request/mark'
import { pauseNoteId, TURN_PAUSE_SENDER } from '@/mexerica/turn-pause/actor'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { stampChromeAsk } from './asker'
import {
  attachExtensionStream,
  clearExtensionHubForTests,
  registerExtensionLink,
  resolveExtensionCallResult,
} from './hub'
import { chromeExtensionToolModule, chromeExtTurnLine } from './tool-module'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const run = new ObjectId().toHexString()
const [team, owner, mate] = Array.from({ length: 3 }, () => new ObjectId().toHexString()) as [
  string,
  string,
  string,
]
const bot = `bot-${run}`
const otherBot = `other-bot-${run}`
const mateBot = `mate-bot-${run}`
const helper = `helper-${run}`
const group = `group-${run}`
const direct = `direct-${run}`
const link = '11111111-1111-4111-8111-111111111111'
const sentAt = new Date().toISOString()
const ops: string[] = []
let count = 0
let turns = 0

const person = (id: string) => ({
  version: 1,
  sender: { type: 'user', id, displayName: id },
  source: 'nuphos',
  sentAt,
})
const agent = (id: string) => ({
  version: 1,
  sender: { type: 'agent', id, displayName: id },
  source: 'agent.thread',
  sourceSessionId: id,
  sentAt: new Date().toISOString(),
})

async function post(metadata: unknown, chat = group) {
  const index = count++

  await agentMessages().insertOne({
    sessionId: chat,
    userId: owner,
    index,
    messageId: `m${String(index)}`,
    role: 'user',
    parts: [{ type: 'text', text: 'post' }],
    metadata,
  } as never)
  await agentConversations().updateOne({ sessionId: chat }, { $set: { messageCount: count } })
}

type Opening = { id?: string; metadata?: unknown; speaksIn?: string } & Pick<
  Partial<PendingUserMessage>,
  'answers'
>

async function startTurn(
  messages: Opening[],
  sessionId = bot,
  resumed = false,
  channelIds?: string[],
) {
  const turnKey = `turn-${String(++turns)}`

  await agentConversations().updateOne(
    { sessionId },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  await stampChromeAsk(
    { sessionId, teamId: team, turnKey, userId: owner, resumed, channelIds },
    messages,
  )
}

/** The notice the Bot really gets of a chat's new posts. */
async function unread(chat: string) {
  const channel = (await agentConversations().findOne({ sessionId: chat }))!

  return withChannelPosts(bot, owner, [
    {
      source: 'agent.resource',
      metadata: channelNoticeSender(team, channel, 'chat'),
      renderedText: channelNotice(channel),
    },
  ])
}

/** The turn a chat's new posts start. */
async function wake(chat = group) {
  const { messages, markRead } = await unread(chat)

  await markRead()
  await startTurn(messages)
}

const endTurn = (sessionId = bot) =>
  agentConversations().updateOne(
    { sessionId },
    { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
  )
const event = (id: string, by?: string) => [{ metadata: withAskedBy(systemSender(id, id), by) }]

/** Whether the Chrome answers this conversation, by the tool and by what the turn is told. */
async function reaches(sessionId = bot) {
  const ctx = { userId: owner, teamId: team, sessionId, locale: 'en' }
  const before = ops.length
  const result = await chromeExtensionToolModule(ctx).handlers(ctx).chrome_extension!({
    op: 'look',
    tabId: 7,
  })
  const line = await chromeExtTurnLine(ctx)
  const reached = ops.length > before

  expect(Boolean(result.isError)).toBe(!reached)
  expect(Boolean(line?.includes('Inbox'))).toBe(reached)
  if (!reached) expect(JSON.stringify(result.content)).toContain("only this Bot's owner")

  return reached
}

describe.skipIf(!process.env.TEST_MONGODB_URI)("who may ask for the owner's Chrome", () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Team',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(owner), role: 'ADMIN' }],
    } as never)
  })

  beforeEach(async () => {
    count = 0
    const base = { teamId: team, firstMessage: '', messageCount: 0, createdAt: new Date() }
    const chat = { kind: 'channel', agentSessionIds: [bot], agentReadIndex: { [bot]: -1 } }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, userId: owner },
      { ...base, sessionId: otherBot, userId: owner },
      { ...base, sessionId: helper, userId: owner },
      { ...base, sessionId: mateBot, userId: mate },
      { ...base, ...chat, sessionId: group, userId: owner, group: true, participantIds: [mate] },
      { ...base, ...chat, sessionId: direct, userId: owner, generalAccess: 'none' },
    ] as never)
    registerExtensionLink(owner, {
      linkId: link,
      teamId: team,
      sessionId: 'panel',
      driverMode: 'auto',
      backgroundMode: 'tab-group',
      pageTitle: 'Inbox',
    })
    attachExtensionStream(owner, link, {
      send: (event) => {
        if (event.type !== 'call') return
        ops.push(event.op)
        resolveExtensionCallResult(owner, link, event.callId, { ok: true, data: {} })
      },
      close: () => {},
    })
  })

  afterEach(async () => {
    clearExtensionHubForTests()
    await agentMessages().deleteMany({ sessionId: { $in: [group, direct] } })
    await agentConversations().deleteMany({ teamId: team })
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(team) })
    await reminders().deleteMany({ teamId: team })
    await closeDb()
  })

  test('in a group, the owner asking reaches it', async () => {
    await post(person(owner))
    await wake()
    expect(await reaches()).toBe(true)
  })

  test('in a group, a teammate asking is refused', async () => {
    await post(person(mate))
    await wake()
    expect(await reaches()).toBe(false)
  })

  test.each([
    ['before', [mate, owner]],
    ['after', [owner, mate]],
  ])('a teammate asking %s the owner in the same turn is refused', async (_when, writers) => {
    for (const writer of writers) await post(person(writer))
    await wake()
    expect(await reaches()).toBe(false)
  })

  test('a teammate who writes while the turn runs is refused, and the next turn is free', async () => {
    await post(person(owner))
    await wake()
    expect(await reaches()).toBe(true)
    await post(person(mate))
    expect(await reaches()).toBe(false)
    await wake()
    expect(await reaches()).toBe(false)
    await post(person(owner))
    await wake()
    expect(await reaches()).toBe(true)
  })

  test("another person's Bot is refused; the owner's own Bot changes nothing", async () => {
    await post(person(owner))
    await post(agent(otherBot))
    await wake()
    expect(await reaches()).toBe(true)
    await post(person(owner))
    await post(agent(mateBot))
    await wake()
    expect(await reaches()).toBe(false)
    await post(agent(otherBot))
    await wake()
    expect(await reaches()).toBe(false)
  })

  test('the private chat and the direct conversation of the owner do not change', async () => {
    await post(person(owner), direct)
    await wake(direct)
    expect(await reaches()).toBe(true)
    await post(agent(helper), direct)
    await wake(direct)
    expect(await reaches()).toBe(true)
    await startTurn([{ metadata: person(owner) }])
    expect(await reaches()).toBe(true)
    await startTurn([{}])
    expect(await reaches()).toBe(true)
  })

  test('messages of the owner and a teammate queued into one turn are refused', async () => {
    await startTurn([{ metadata: person(owner) }, { metadata: person(mate) }])
    expect(await reaches()).toBe(false)
  })

  test('work handed to a helper follows who asked for it', async () => {
    await post(person(mate))
    await wake()
    await startTurn([{ metadata: agent(bot) }], helper)
    expect(await reaches(helper)).toBe(false)
    await post(person(owner))
    await wake()
    await startTurn([{ metadata: agent(bot) }], helper)
    expect(await reaches(helper)).toBe(true)
  })

  test("the owner's automation reaches it; someone else's and outside events do not", async () => {
    await startTurn(event('trigger:1', owner))
    expect(await reaches()).toBe(true)
    await startTurn(event('trigger:1', mate))
    expect(await reaches()).toBe(false)
    await startTurn(event('github'))
    expect(await reaches()).toBe(false)
  })

  test.each([
    ['the owner', owner, true],
    ['a teammate', mate, false],
  ])('what follows a request of %s stays that request', async (_who, writer, reached) => {
    await post(person(writer))
    await wake()
    await endTurn()
    expect(await reaches()).toBe(reached)
    // The product's own nudge, the answer to the Bot's question, a resumed turn, the chat's reminder.
    await startTurn(event('nuphos'))
    expect(await reaches()).toBe(reached)
    await startTurn(event('nuphos:decision', owner))
    expect(await reaches()).toBe(reached)
    await startTurn([], bot, true)
    expect(await reaches()).toBe(reached)
    await startTurn([
      { metadata: { ...systemSender(`nuphos:channel-reminder:${group}`, 'x'), postsFrom: 0 } },
    ])
    expect(await reaches()).toBe(reached)
  })

  test('what nobody asked for now is refused while a teammate is among the last requests', async () => {
    await post(person(mate))
    await wake()
    await endTurn()
    await post(person(owner), direct)
    await wake(direct)
    expect(await reaches()).toBe(true)
    // The Bot woke by itself, or a notice of the product came: either may follow the teammate's.
    await endTurn()
    expect(await reaches()).toBe(false)
    await startTurn(event('mexerica:plugins'))
    expect(await reaches()).toBe(false)
    await post(person(owner), direct)
    await wake(direct)
    expect(await reaches()).toBe(true)
  })

  test("the owner's answer, a resumed turn and Continue go on with the owner's last turn", async () => {
    const goesOn = [
      () => startTurn(event('nuphos:decision', owner)),
      () => startTurn([], bot, true),
      () => startTurn([{ id: pauseNoteId('p1', 'continue'), ...event(TURN_PAUSE_SENDER)[0] }]),
    ]

    await post(person(mate))
    await wake()
    for (const go of goesOn) {
      await go()
      expect(await reaches()).toBe(false)
    }
    await post(person(owner), direct)
    await wake(direct)
    for (const go of goesOn) {
      await go()
      expect(await reaches()).toBe(true)
    }
  })

  test.each([
    ['its message', undefined],
    ['its run', [group]],
  ])('a teammate who writes in the group %s speaks in is refused', async (_from, channelIds) => {
    await post(person(mate))
    await startTurn(
      [
        {
          id: pauseNoteId('p2', 'reassign'),
          ...event(TURN_PAUSE_SENDER)[0],
          ...(channelIds ? {} : { speaksIn: group }),
        },
      ],
      bot,
      false,
      channelIds,
    )
    // What was there before is not part of the turn, until the turn reads it.
    expect(await reaches()).toBe(true)
    await post(person(owner))
    expect(await reaches()).toBe(true)
    const { markRead } = await unread(group)
    const unmark = await markRead()

    expect(await reaches()).toBe(false)
    await unmark()
    expect(await reaches()).toBe(true)
    await post(person(mate))
    expect(await reaches()).toBe(false)
  })

  test("an outside event in the group next to the owner's request is refused", async () => {
    await post(person(owner))
    await post(systemSender('github', 'GitHub'))
    await wake()
    expect(await reaches()).toBe(false)
    await post(person(owner))
    await wake()
    expect(await reaches()).toBe(true)
  })

  test('work handed over is asked by whoever asked when it was sent', async () => {
    await post(person(mate))
    await wake()
    await Bun.sleep(5)
    const handed = [{ metadata: { ...agent(bot), sentAt: new Date().toISOString() } }]

    await endTurn()
    await startTurn(handed, helper)
    expect(await reaches(helper)).toBe(false)
    await Bun.sleep(5)
    await post(person(owner))
    await wake()
    await startTurn(handed, helper)
    expect(await reaches(helper)).toBe(false)
  })

  test('work the Bot schedules is asked by whoever asked then', async () => {
    for (const [writer, reached] of [
      [mate, false],
      [owner, true],
    ] as const) {
      await post(person(writer))
      await wake()
      const { reminder } = await createReminder({
        userId: owner,
        callerSessionId: bot,
        text: 'open the page',
        dueAt: new Date(Date.now() + 60_000).toISOString(),
        kind: 'alarm',
      })

      await startTurn(event(`scheduled-work:${reminder._id.toHexString()}`))
      expect(await reaches()).toBe(reached)
    }
  })

  test('the turn preparation records who asked, for every message that opens the turn', async () => {
    const prepare = async (id: string, opening: unknown[]) => {
      const run = createAgentRun(owner, bot, `stream-${id}`)

      agentRuns.set(run.key, run)
      try {
        await preparePreviewTurn(
          {
            run,
            sessionId: bot,
            teamId: team,
            userId: owner,
            actorUserId: owner,
            origin: 'user',
            messages: opening.map((metadata, i) => ({
              id: `${id}-${String(i)}`,
              role: 'user',
              metadata,
              parts: [{ type: 'text', text: 'hi' }],
            })),
            firstMessage: 'hi',
            locale: 'en',
            endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
          } as unknown as PreviewChatTurnArgs,
          `request-${id}`,
        )

        return await reaches()
      } finally {
        agentRuns.delete(run.key)
      }
    }

    expect(await prepare('alone', [person(owner)])).toBe(true)
    await post(person(mate))
    const { messages } = await unread(group)

    expect(await prepare('mixed', [person(owner), messages[0]!.metadata])).toBe(false)
  }, 30_000)

  test('a running turn with no record of who asked is refused', async () => {
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { claudeCodePreviewContext: { activeTurnKey: 'unknown' } } },
    )
    expect(await reaches()).toBe(false)
  })
})
