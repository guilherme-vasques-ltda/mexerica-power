// Stopped work in the person's Chrome never goes on by itself, against a real MongoDB with
// transactions. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { closeDb, connectDb, db } from '@/lib/db'

import { stampChromeAsk } from './asker'
import { callChrome, clearHoldsForTests, endChrome, holdChrome, releaseChrome } from './hold'
import {
  attachExtensionStream,
  clearExtensionHubForTests,
  registerExtensionLink,
  resolveExtensionCallResult,
} from './hub'
import { followSteer } from './request-trace'
import { saveContinue, saveEnd, savePause } from './stop-store'

const [team, owner] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
const bot = `bot-${team}`
const helper = `helper-${team}`
const another = `another-${team}`
const group = `group-${team}`
const scope = { userId: owner, conversationId: bot }
const link = '11111111-1111-4111-8111-111111111111'
const [first, second] = [crypto.randomUUID(), crypto.randomUUID()]
let turns = 0

const person = () => ({
  version: 1,
  sender: { type: 'user', id: owner, displayName: owner },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
})
const from = (id: string) => ({
  version: 1,
  sender: { type: 'agent', id, displayName: id },
  source: 'agent.thread',
  sourceSessionId: id,
  sentAt: new Date().toISOString(),
})

/** Each moment is its own millisecond, as between two things a person does. */
async function startTurn(metadata: unknown, sessionId = bot, resumed = false) {
  const turnKey = `turn-${String(++turns)}`

  await Bun.sleep(3)
  await agentConversations().updateOne(
    { sessionId },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  await stampChromeAsk({ sessionId, teamId: team, turnKey, userId: owner, resumed }, [{ metadata }])
  await Bun.sleep(3)
}

const goesOut = async (sessionId = bot) =>
  (
    await callChrome({
      userId: owner,
      teamId: team,
      sessionId,
      agentName: 'Bot',
      op: 'look',
      params: {},
    })
  ).ok

describe.skipIf(!process.env.TEST_MONGODB_URI)('a stop in Chrome', () => {
  beforeAll(connectDb)

  beforeEach(async () => {
    const base = { teamId: team, userId: owner, firstMessage: '', messageCount: 0 }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, title: 'Bot', createdAt: new Date() },
      { ...base, sessionId: helper, title: 'Helper', createdAt: new Date() },
      { ...base, sessionId: another, title: 'Another', createdAt: new Date() },
      { ...base, sessionId: group, title: 'Group', createdAt: new Date() },
    ] as never)
    registerExtensionLink(owner, {
      linkId: link,
      teamId: team,
      driverMode: 'auto',
      backgroundMode: 'tab-group',
    })
    attachExtensionStream(owner, link, {
      send: (event) => {
        if (event.type === 'call')
          queueMicrotask(() => resolveExtensionCallResult(owner, link, event.callId, { ok: true }))
      },
      close: () => {},
    })
  })

  afterEach(async () => {
    clearHoldsForTests()
    clearExtensionHubForTests()
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ sessionId: group })
    await db().collection('agent_reminders').deleteMany({ teamId: team })
  })

  afterAll(closeDb)

  test('a pause that ends by its time limit does not let the work go on', async () => {
    await startTurn(person())
    expect(await goesOut()).toBe(true)
    await Promise.all([holdChrome(scope, first, 20, 20), savePause(scope, first)])
    await Bun.sleep(60)
    expect(await goesOut()).toBe(false)
    // The same after a restart of the server, which forgets what is in memory.
    clearHoldsForTests()
    expect(await goesOut()).toBe(false)
  })

  test('Continue lets it go on, and nothing else does', async () => {
    await startTurn(person())
    await savePause(scope, first)
    await saveContinue(scope, second)
    expect(await goesOut()).toBe(false)
    await saveContinue(scope, first)
    expect(await goesOut()).toBe(true)
  })

  test('a new message of the person works, in a pause whose app is gone too', async () => {
    await startTurn(person())
    await savePause(scope, first)
    await startTurn(person())
    expect(await goesOut()).toBe(true)
    await saveEnd(scope)
    expect(await goesOut()).toBe(false)
    await startTurn(person())
    expect(await goesOut()).toBe(true)
  })

  test('a turn that only goes on with stopped work stays stopped', async () => {
    const before = person()

    await startTurn(before)
    await endChrome(scope, first)
    await saveEnd(scope)
    for (const [message, resumed] of [
      [before, false],
      [before, true],
      [systemSender('notice', 'notice'), false],
    ] as const) {
      await startTurn(message, bot, resumed)
      expect(await goesOut()).toBe(false)
    }
  })

  test('a helper follows the request of the Bot that called it', async () => {
    await startTurn(person())
    await saveEnd(scope)
    await startTurn(from(bot), helper)
    expect(await goesOut(helper)).toBe(false)
    await startTurn(person())
    await startTurn(from(bot), helper)
    expect(await goesOut(helper)).toBe(true)
  })

  test('Continue does not bring back what an earlier stop ended', async () => {
    await startTurn(person())
    await saveEnd(scope)
    await savePause(scope, first)
    await saveContinue(scope, first)
    expect(await goesOut()).toBe(false)
    await startTurn(person())
    await savePause(scope, first)
    await savePause(scope, second)
    await saveContinue(scope, second)
    expect(await goesOut()).toBe(false)
  })

  test('renewing a pause does not stop what was asked for after it', async () => {
    await startTurn(person())
    await holdChrome(scope, first)
    await savePause(scope, first)
    await startTurn(person())
    await savePause(scope, first)
    expect(await goesOut()).toBe(false)
    releaseChrome(scope, first)
    expect(await goesOut()).toBe(true)
  })

  test('Stop, the time limit and the app closing end the work, paused before or not', async () => {
    for (const paused of [false, true]) {
      await startTurn(person())
      expect(await goesOut()).toBe(true)
      if (paused) await Promise.all([holdChrome(scope, first), savePause(scope, first)])
      await Promise.all([endChrome(scope, first), saveEnd(scope)])
      // Neither a late Continue nor a restart of the server brings it back.
      await saveContinue(scope, first)
      releaseChrome(scope, first)
      clearHoldsForTests()
      expect(await goesOut()).toBe(false)
    }
  })

  test('other conversations of the person go on', async () => {
    await startTurn(person())
    await startTurn(person(), another)
    await startTurn(from(another), helper)
    await Promise.all([holdChrome(scope, first), savePause(scope, first)])
    expect(await goesOut()).toBe(false)
    expect(await goesOut(another)).toBe(true)
    expect(await goesOut(helper)).toBe(true)
    await Promise.all([endChrome(scope, first), saveEnd(scope)])
    expect(await goesOut(another)).toBe(true)
    expect(await goesOut(helper)).toBe(true)
  })

  test('an automation goes on in the same conversation, and so does what it hands on', async () => {
    await startTurn(person())
    for (const id of ['trigger:1', 'mexerica-webhook:x', 'github', 'meeting:1']) {
      await startTurn(systemSender(id, id))
      await startTurn(from(bot), helper)
      await Promise.all([holdChrome(scope, first), savePause(scope, first)])
      expect(await goesOut()).toBe(true)
      expect(await goesOut(helper)).toBe(true)
      await Promise.all([endChrome(scope, first), saveEnd(scope)])
      expect(await goesOut()).toBe(true)
      expect(await goesOut(helper)).toBe(true)
    }
  })

  test('what the person writes into the turn of an automation stops with the rest', async () => {
    await startTurn(systemSender('trigger:1', 'trigger'))
    await followSteer(bot, `turn-${String(turns)}`)
    expect(await goesOut()).toBe(true)
    await saveEnd(scope)
    expect(await goesOut()).toBe(false)
    await Bun.sleep(3)
    await followSteer(bot, `turn-${String(turns)}`)
    expect(await goesOut()).toBe(true)
  })

  test('what the Bot left for later stops, and what the person scheduled does not', async () => {
    const scheduled = async (createdBy: string) => {
      const _id = new ObjectId()

      await db()
        .collection('agent_reminders')
        .insertOne({ _id, teamId: team, sessionId: bot, createdBy, createdAt: new Date() })

      return systemSender(`scheduled-work:${_id.toHexString()}`, 'Scheduled work')
    }

    await startTurn(person())
    const [byBot, byPerson] = [await scheduled('conversation'), await scheduled('owner')]

    await Bun.sleep(3)
    await saveEnd(scope)
    await startTurn(byBot)
    expect(await goesOut()).toBe(false)
    await startTurn(byPerson)
    expect(await goesOut()).toBe(true)
  })

  test('a Bot that got the work through a group stops with it', async () => {
    await startTurn(person())
    await agentMessages().insertOne({
      sessionId: group,
      messageId: 'post',
      role: 'user',
      index: 0,
      parts: [],
      metadata: from(bot),
      createdAt: new Date(),
    } as never)
    await Bun.sleep(3)
    await agentConversations().updateOne({ sessionId: another }, {
      $set: {
        claudeCodePreviewContext: { activeTurnKey: 'read' },
        mexericaChromeAsks: [
          { turnKey: 'read', at: new Date(), apart: true, chats: [{ id: group, from: 0 }] },
        ],
      },
    } as never)
    expect(await goesOut(another)).toBe(true)
    await Promise.all([endChrome(scope, first), saveEnd(scope)])
    expect(await goesOut(another)).toBe(false)
  })

  test('a stop in a conversation the person cannot read is not kept', async () => {
    const stranger = { userId: new ObjectId().toHexString(), conversationId: bot }

    await agentConversations().updateOne({ sessionId: bot }, { $set: { generalAccess: 'none' } })
    await savePause(stranger, first)
    await saveEnd(stranger)
    expect(await agentConversations().findOne({ sessionId: bot })).not.toHaveProperty(
      'mexericaChromeStops',
    )
  })
})
