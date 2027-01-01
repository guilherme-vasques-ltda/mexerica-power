/* eslint-disable @typescript-eslint/no-unsafe-assignment -- route answers are read loosely */
// What must never reach Linear in someone's name: a Bot's refusal outlives the Bot, the person's
// own words stay out of titles, and a yes ends with the stay in the team.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  agentConversations,
  setConversationAvatar,
  setConversationParent,
  updateConversationTitle,
} from '@/lib/agent/db'
import { recordTranscript } from '@/lib/agent/db/transcript-conversation-record'
import { fallbackTitle } from '@/lib/agent/title-fallback'
import { withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import '../held-access'
import { keepBelow } from '../bot-deletion/heirs'
import { removeLinearOnDeparture } from '../linear/departures'
import { setAccountBot } from '../linear/grants'
import { linearKeys } from '../linear/store'
import { currentEntry } from '../official-mcp/membership'
import { nestInProject } from '../projects/nesting'

import { ana, bia, issueHarness, team } from './tests/project-issues.harness.fixture'
import { issueConsents } from './sync-store'
import { pull, syncHarness } from './sync.harness.fixture'

const h = issueHarness()
const s = syncHarness(h)
const titles = () => h.linear().issues.map((issue) => issue.title)
const NONE = { credentialAccess: { personalCredentialIds: [] } }

async function started(over: Record<string, unknown> = {}) {
  const linked = await h.linked({ kind: 'team', id: h.linear().red })

  return { ...linked, sessionId: await s.addTask(linked.project._id, ana, over) }
}

async function addBot(over: Record<string, unknown> = {}) {
  const botId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId: botId,
    userId: ana,
    teamId: team,
    avatar: '05-bot',
    title: 'Bot',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...over,
  } as never)

  return botId
}

const allow = (accountId: string, botId: string, verbs: ('read' | 'create' | 'edit')[]) =>
  setAccountBot(
    { teamId: team, userId: ana, membership: 0, teamRole: 'EDITOR' },
    accountId,
    botId,
    verbs,
  )

/** The writes of a Bot deletion that touch the Tasks below it. */
async function deleteBot(botId: string, sessionId: string) {
  const bot = (await agentConversations().findOne({ sessionId: botId }))!

  await withTransaction((session) =>
    keepBelow(bot, { teamId: team, userId: ana }, [botId], session),
  )
  await agentConversations().deleteOne({ sessionId: botId })
  await agentConversations().updateOne({ sessionId }, { $unset: { parentSessionId: '' } })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what a Bot could not do', () => {
  test('stays undone once the Bot is deleted, whichever way it was refused', async () => {
    for (const how of ['verbs', 'selection'] as const) {
      const botId = await addBot(how === 'selection' ? NONE : {})
      const { sessionId, key } = await started({ parentSessionId: botId })

      if (how === 'verbs') await allow(key.id, botId, [])
      await s.tick()
      expect((await s.ledger(sessionId))!.lastError).toBe('linear_bot_not_allowed')
      await deleteBot(botId, sessionId)
      await s.tick()
      expect(s.writes()).toEqual([])
      expect((await s.ledger(sessionId))!.lastError).toBe('linear_bot_not_allowed')
    }
  })

  test('stays undone when the Task moves out, and what it could do goes on', async () => {
    const botId = await addBot()
    const { sessionId, key } = await started({ parentSessionId: botId })

    await allow(key.id, botId, ['read'])
    expect(await setConversationParent(sessionId, ana, team, null)).toBe('ok')
    await s.tick()
    expect(s.writes()).toEqual([])
    await allow(key.id, botId, ['read', 'create', 'edit'])
    await s.tick(8 * 60 * 60_000)
    expect(titles()).toContain('Fix the checkout')
  })

  test('stays undone when the Bot itself becomes a plain conversation', async () => {
    const botId = await addBot()
    const { project, key } = await h.linked({ kind: 'team', id: h.linear().red })
    const issue = h.linear().issues[1]!
    const followed = {
      id: 'linear',
      key: `linear/${h.linear().org}/${issue.id}`,
      provider: 'linear',
      integrationId: h.linear().org,
      resourceId: issue.id,
      title: 'X-1',
      url: 'https://linear.app/sample/issue/X-1',
      state: 'unstarted',
      linkedAt: new Date().toISOString(),
    }

    await s.addTask(project._id, ana, {
      parentSessionId: botId,
      linkedResources: [followed, pull(1, 'merged')],
    })
    s.landed.add('github/1/2/1')
    await allow(key.id, botId, ['read'])
    await s.sweep()
    await s.tick()
    expect(await setConversationAvatar(botId, null, ana)).toBeTruthy()
    await s.tick(24 * 60 * 60_000)
    await s.tick(24 * 60 * 60_000)
    expect(s.writes()).toEqual([])
  })

  test('nor does a Bot that was a project’s own, until the person chooses it by name', async () => {
    const { project, key } = await started()
    const botId = await addBot()

    await agentConversations().updateOne({ sessionId: botId }, { $set: { projectBotId: botId } })
    const sessionId = await s.addTask(project._id, ana, { parentSessionId: botId })

    await s.sweep()
    expect(await s.ledger(sessionId)).toMatchObject({
      issueId: null,
      lastError: 'linear_bot_not_allowed',
    })
    await allow(key.id, botId, ['read', 'create', 'edit'])
    await s.tick()
    expect((await s.ledger(sessionId))!.issueId).toBeString()
  })

  for (const verbs of [null, ['read']] as const)
    test(`nor does its Task once an agent moves it under another Bot, ${verbs ? 'chosen to read' : 'never chosen'}`, async () => {
      const { project, key } = await started()
      const [former, other] = [await addBot(), await addBot()]

      await agentConversations().updateOne(
        { sessionId: former },
        { $set: { projectBotId: former } },
      )
      if (verbs) await allow(key.id, former, [...verbs])
      const sessionId = await s.addTask(project._id, ana, { parentSessionId: former })
      const move = nestInProject({ userId: ana, teamId: team }, sessionId, other)

      await expect(move).rejects.toMatchObject({ code: 'thread_gains_access' })
      await s.sweep()
      expect((await s.ledger(sessionId))?.issueId ?? null).toBeNull()
    })

  test('nor does its Task in two moves, nor under a chat of no Bot', async () => {
    const { project, key } = await started()
    const [reader, other] = [await addBot(), await addBot()]
    const move = (sessionId: string, to: string | null) =>
      nestInProject({ userId: ana, teamId: team }, sessionId, to)
    const refused = { code: 'thread_gains_access' }

    await allow(key.id, reader, ['read'])
    const sessionId = await s.addTask(project._id, ana, { parentSessionId: reader })
    const plain = await s.addTask(project._id, ana)

    await expect(move(sessionId, plain)).rejects.toMatchObject(refused)
    await move(sessionId, null)
    await expect(move(sessionId, other)).rejects.toMatchObject(refused)
    await expect(move(sessionId, plain)).rejects.toMatchObject(refused)
    await move(sessionId, reader)
    await move(sessionId, null)
    await agentConversations().deleteOne({ sessionId: reader })
    await expect(move(sessionId, other)).rejects.toMatchObject(refused)
    await s.sweep()
    expect((await s.ledger(sessionId))?.issueId ?? null).toBeNull()
  })

  test('without any Linear of the person, such a Task still moves', async () => {
    const { project } = await started()
    const [former, other] = [await addBot(), await addBot()]

    await agentConversations().updateOne({ sessionId: former }, { $set: { projectBotId: former } })
    await linearKeys().deleteMany({ teamId: team, userId: ana })
    const sessionId = await s.addTask(project._id, ana, { parentSessionId: former })

    await nestInProject({ userId: ana, teamId: team }, sessionId, other)
    expect(await agentConversations().findOne({ sessionId })).toMatchObject({
      parentSessionId: other,
    })
  })

  test('nor does a chat whose connections leave Linear out', async () => {
    await started(NONE)
    await s.sweep()
    expect(s.writes()).toEqual([])
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('the title of a new issue', () => {
  test('is never what the person wrote, however the title was cut from it', async () => {
    const message = `https://files.example.invalid/${'a'.repeat(520)} my private words`
    const { sessionId } = await started({ titleNamed: undefined })

    await recordTranscript(
      {
        sessionId,
        userId: ana,
        teamId: team,
        messages: [],
        firstMessage: message,
        title: '',
      } as never,
      1,
      new Date(),
    )
    expect((await agentConversations().findOne({ sessionId }))!.title).toBe('my private words')
    await s.sweep()
    expect(s.writes()).toEqual([])
    await s.tick()
    expect(titles().join()).not.toContain('private')
    expect((await s.ledger(sessionId))!.issueId).toBeString()
  })

  test('nor words removed from the conversation, even in a title an agent chose', async () => {
    const message = 'my private words'
    const { sessionId, project } = await started({
      title: fallbackTitle(message),
      titleNamed: undefined,
      firstMessage: message,
    })
    const named = await s.addTask(project._id, ana, { firstMessage: '' })

    await s.change(sessionId, { firstMessage: '' })
    await s.tick()
    expect((await s.ledger(sessionId))!.issueId).toBeString()
    expect((await s.ledger(named))!.issueId).toBeString()
    expect(titles().join()).not.toContain('private')
    expect(titles()).not.toContain('Fix the checkout')
  })

  test('is the one an agent gave, until something else replaces it', async () => {
    const { sessionId, project } = await started({ title: 'raw', titleNamed: undefined })
    const replaced = await s.addTask(project._id, ana, { title: 'raw words' })

    await updateConversationTitle(sessionId, ana, 'Named by the agent')
    await s.tick()
    expect(titles()).toContain('Named by the agent')
    expect((await s.ledger(replaced))!.issueId).toBeString()
    expect(titles()).not.toContain('raw words')
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('a yes', () => {
  test('ends when its person leaves the team, also when what they left could not be erased', async () => {
    for (const erased of [true, false]) {
      const { project } = await started()
      const call = h.as({ userId: bia })
      const base = `/${project._id}/issues`
      const at = { _id: new ObjectId(team) }

      await h.addKey(bia, [h.linear().red])
      const { generation } = (await call('GET', `${base}/link`)).body.link

      await call('PUT', `${base}/consent`, { allowed: true, creating: true, generation })
      expect((await call('GET', `${base}/link`)).body.consent).toBe('yes')
      const doc = (await teams().findOne(at))!
      const back = doc.members.find((member) => member.userId.toHexString() === bia)!

      await teams().updateOne(
        { ...at, members: { $elemMatch: { userId: back.userId, deletedAt: { $exists: false } } } },
        { $set: { 'members.$.deletedAt': new Date() } },
      )
      if (erased) {
        await removeLinearOnDeparture(team, bia)
        expect(await issueConsents().countDocuments({ userId: bia })).toBe(0)
      }
      await teams().updateOne(at, { $push: { members: { ...back, joinedAt: new Date() } } })
      const key = await h.addKey(bia, [h.linear().red])

      await linearKeys().updateOne(
        { _id: key._id },
        { $set: { membership: (await currentEntry(team, bia))! } },
      )
      const task = { title: 'After the return', titleNamed: 'After the return' }

      await s.addTask(project._id, bia, task)
      await s.tick()
      expect(titles()).not.toContain('After the return')
      expect((await call('GET', `${base}/link`)).body.consent).not.toBe('yes')
      await teams().updateOne(at, { $set: { members: doc.members } })
    }
  })
})
