// A Bot that starts a conversation, against a real MongoDB: the claims, the limits and the fixed post
// id are query semantics. The model is the only part played by the test.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { attributionHeader, parseMessageMetadata } from '@/lib/agent/message-metadata'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { localDay } from '@/mexerica/berga/brief-policy'
import { loops } from '@/mexerica/loops/store'

import { look } from './look'
import { MAX_ASKS_PER_BOT, MAX_PER_PERSON } from './policy'
import { createInitiativeRoutes } from './routes'
import {
  claimDue,
  claimOutreach,
  INITIATIVE_TEAM_DATA,
  initiativeId,
  initiatives,
  outreach,
  outreachOn,
  saveInitiative,
} from './store'
import { sweepInitiatives } from './sweeper'

import type { InitiativeRouteDeps } from './routes'
import type { Words } from './speak'
import type { Initiative } from './store'

const owner = new ObjectId()
const OWNER = owner.toHexString()
const team = new ObjectId()
const TEAM = team.toHexString()
const BOT = `bot-${TEAM}`
const CHAT = `chat-${TEAM}`
const JOB = `job-${TEAM}`
const HOUR = 3_600_000
const DAY = '2026-12-23'
// 15:00 in São Paulo.
const T0 = new Date('2026-12-23T18:00:00Z')
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR)
const SPEAK: Words = { speak: true, message: 'O orçamento espera sua resposta.', reason: 'Parado.' }

let prompts: string[] = []
let answer: () => Promise<Words> = async () => SPEAK
const deps = (now = T0) => ({
  now: () => now,
  ask: (_scope: unknown, prompt: string) => {
    prompts.push(prompt)

    return answer()
  },
})
const stored = async () => (await initiatives().findOne({ _id: initiativeId(OWNER, BOT) }))!
const deletions = () => db().collection<{ _id: string }>('account_deletion_requests')
const posts = () => agentMessages().find({ sessionId: CHAT }).sort({ index: 1 }).toArray()

async function allow(fields: Partial<Initiative> = {}) {
  await initiatives().insertOne({
    _id: initiativeId(OWNER, BOT),
    userId: OWNER,
    teamId: TEAM,
    botId: BOT,
    enabled: true,
    quietStart: 22 * 60,
    quietEnd: 8 * 60,
    timeZone: 'America/Sao_Paulo',
    nextLookAt: new Date(0),
    updatedAt: T0,
    ...fields,
  })
}

const question = (id: string, askedAt = at(-3)) => ({
  id,
  question: 'Aprovo o orçamento de R$ 900?',
  askedAt,
  status: 'open',
})
const waiting = (ids: string[], askedAt?: Date) =>
  agentConversations().updateOne(
    { sessionId: JOB },
    { $set: { inputRequests: ids.map((id) => question(id, askedAt)) as never } },
  )

const finish = (id = 'r', hours = -2) =>
  agentConversations().updateOne(
    { sessionId: JOB },
    { $set: { taskReport: { id, status: 'done', summary: 'Planilha pronta.', at: at(hours) } } },
  )

const chatPost = (sourceSessionId: string, hours = -1) =>
  agentMessages().insertOne({
    sessionId: CHAT,
    userId: OWNER,
    messageId: 'm',
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: sourceSessionId === JOB ? 'Planilha pronta.' : 'Convite azul.' }],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: BOT, displayName: 'Lia' },
      source: 'agent.thread',
      sourceSessionId,
      sentAt: at(hours).toISOString(),
    },
    createdAt: at(hours),
    updatedAt: at(hours),
  })

const followUp = (reason: string, hours: number, created = -48) =>
  loops().insertOne({
    _id: new ObjectId(),
    sessionId: BOT,
    userId: OWNER,
    teamId: TEAM,
    requestedBy: OWNER,
    status: 'active',
    reason,
    check: 'Conferir',
    checks: 0,
    maxChecks: 8,
    wakes: [],
    tokens: 0,
    deadlineAt: at(hours),
    createdAt: at(created),
    updatedAt: at(created),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a Bot that starts a conversation', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertOne({
      _id: owner,
      email: `${OWNER}@example.test`,
      name: 'Ana',
      username: OWNER,
      language: 'pt-BR',
      avatarURL: '',
      createdAt: T0,
      updatedAt: T0,
    } as never)
    await teams().insertOne({
      _id: team,
      name: 'initiative-test',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: T0,
      updatedAt: T0,
      members: [{ userId: owner, role: 'ADMIN', joinedAt: T0 }],
    } as never)
  })
  beforeEach(async () => {
    prompts = []
    answer = async () => SPEAK
    const base = {
      userId: OWNER,
      teamId: TEAM,
      firstMessage: '',
      messageCount: 0,
      generalAccess: 'none',
      createdAt: at(-48),
      lastActiveAt: at(-3),
    }

    await agentConversations().insertMany([
      { ...base, sessionId: BOT, title: 'Lia', avatar: 'a', metadata: { locale: 'pt-BR' } },
      { ...base, sessionId: CHAT, title: 'Lia', kind: 'channel', agentSessionIds: [BOT] },
      { ...base, sessionId: JOB, title: 'Orçamento', parentSessionId: BOT },
    ] as never)
  })
  afterEach(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await agentMessages().deleteMany({ sessionId: { $in: [BOT, CHAT, JOB] } })
    await initiatives().deleteMany({ userId: OWNER })
    await loops().deleteMany({ userId: OWNER })
    await outreach().deleteMany({ userId: OWNER })
    await deletions().deleteOne({ _id: OWNER })
  })
  afterAll(async () => {
    await users().deleteOne({ _id: owner })
    await teams().deleteOne({ _id: team })
    await closeDb()
  })

  test('with nothing concrete it never reaches a model', async () => {
    await allow()
    await sweepInitiatives(deps())

    expect(prompts).toEqual([])
    expect(await posts()).toEqual([])
  })

  test('a job waiting for the person becomes one message in their chat, never two', async () => {
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())
    await initiatives().updateOne({ userId: OWNER }, { $set: { nextLookAt: new Date(0) } })
    await sweepInitiatives(deps(at(25)))

    const said = await posts()

    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('R$ 900')
    expect(said).toHaveLength(1)
    expect(said[0]?.metadata?.sender.id).toBe(BOT)
    expect(await stored()).toMatchObject({
      unanswered: 1,
      spokenToday: 1,
      decisions: [{ result: 'spoke', kind: 'waiting', reason: 'Parado.' }],
    })
    expect(await outreachOn(OWNER, DAY)).toBe(1)
  })

  test('an unrelated post leaves the finished job available, with the chat as context', async () => {
    await allow()
    await finish()
    await chatPost(BOT)
    await sweepInitiatives(deps())
    expect(prompts[0]).toContain('Planilha pronta.')
    expect(prompts[0]).toContain('Convite azul.')
  })

  test('a post from the job covers that report, but not a later version', async () => {
    await allow()
    await finish('older', -4)
    await chatPost(JOB, -3)
    await sweepInitiatives(deps())
    expect(prompts).toEqual([])
    await finish('newer', -2)
    await sweepInitiatives(deps(at(1)))
    expect(prompts[0]).toContain('Planilha pronta.')
  })

  test('a deadline within a day is told in the person’s own time; a later one waits', async () => {
    await allow()
    await followUp('Inscrição da feira', 30)
    await sweepInitiatives(deps())
    expect(prompts).toEqual([])
    await followUp('Inscrição da feira', 18)
    await initiatives().updateOne({ userId: OWNER }, { $set: { nextLookAt: new Date(0) } })
    await sweepInitiatives(deps())

    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Thursday, 24 December 2026 at 09:00')
    expect(prompts[0]).not.toContain('Agreed deadline')
  })

  test('the nearest deadline wins even if the other follow-up was created first', async () => {
    await allow()
    await followUp('Amanhã', 20)
    await followUp('Hoje', 0.25, -0.75)
    await sweepInitiatives(deps())
    expect(prompts[0]).toContain('Hoje')
    expect(prompts[0]).not.toContain('Amanhã')
  })

  test('a deadline before the next look outranks an older question', async () => {
    await allow()
    await waiting(['q1'])
    await followUp('Inscrição', 0.25, -0.75)
    await sweepInitiatives(deps())
    expect(prompts[0]).toContain('Inscrição')
  })

  test('a later deadline leaves the waiting question first', async () => {
    await allow()
    await waiting(['q1'])
    await followUp('Inscrição', 20)
    await sweepInitiatives(deps())
    expect(prompts[0]).toContain('R$ 900')
  })

  test('the seven-day default on an old follow-up does not create urgency', async () => {
    await allow()
    await followUp('Só acompanhamento', 18, -150)
    await sweepInitiatives(deps())
    expect(prompts).toEqual([])
    await loops().updateOne({ sessionId: BOT }, { $set: { explicitDeadline: true } })
    await sweepInitiatives(deps(at(1)))
    expect(prompts[0]).toContain('Só acompanhamento')
  })

  test('an answer during generation cancels the post even if another question remains', async () => {
    await allow()
    await waiting(['first', 'second'])
    answer = async () => {
      await waiting(['second'])

      return SPEAK
    }
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
    expect(await stored()).toMatchObject({ asksToday: 1, spokenToday: 0 })
    expect((await stored()).pending).toBeUndefined()
  })

  test('snoozing a question while the Bot thinks cancels the post', async () => {
    await allow()
    await waiting(['q1'])
    answer = async () => {
      await agentConversations().updateOne(
        { sessionId: JOB },
        { $set: { 'inputRequests.0.snoozedUntil': at(2) } },
      )

      return SPEAK
    }
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('a withheld reminder does not explain silence with the reason to send it', async () => {
    await allow()
    await waiting(['q1'])
    answer = async () => {
      await waiting([])

      return SPEAK
    }
    await sweepInitiatives(deps())

    expect((await stored()).decisions).toEqual([{ at: T0, result: 'quiet', kind: 'waiting' }])
    expect(await posts()).toEqual([])
  })

  test('the job itself posts the result while the Bot thinks', async () => {
    await allow()
    await finish()
    answer = async () => {
      await chatPost(JOB, 0)

      return SPEAK
    }
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
    expect((await posts()).map((post) => post.messageId)).toEqual(['m'])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('a finished job the owner snoozed or settled stays quiet', async () => {
    await allow()
    await finish()
    await agentConversations().updateOne(
      { sessionId: JOB },
      { $set: { memberSnoozedUntil: { [OWNER]: at(0.5) } } },
    )
    await sweepInitiatives(deps())
    await agentConversations().updateOne(
      { sessionId: JOB },
      { $set: { memberSettledAt: { [OWNER]: at(0.75) } } },
    )
    await sweepInitiatives(deps(at(1)))
    expect(prompts).toEqual([])
  })

  test('a cancelled follow-up cannot trigger a post after generation', async () => {
    await allow()
    await followUp('Inscrição', 2)
    answer = async () => {
      await loops().updateOne({ sessionId: BOT }, { $set: { status: 'cancelled' } })

      return SPEAK
    }
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('a replaced report cannot trigger a post after generation', async () => {
    await allow()
    await finish()
    answer = async () => {
      await finish('new')

      return SPEAK
    }
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('staying quiet is kept with its reason and still spends the day’s model calls', async () => {
    answer = async () => ({ speak: false, reason: 'Pode esperar.' })
    await allow()
    await waiting(['a', 'b', 'c', 'd', 'e', 'f'])
    for (let i = 0; i < 6; i++) {
      await initiatives().updateOne({ userId: OWNER }, { $set: { nextLookAt: new Date(0) } })
      await sweepInitiatives(deps())
    }

    expect(prompts).toHaveLength(MAX_ASKS_PER_BOT)
    expect(await posts()).toEqual([])
    expect((await stored()).decisions?.[0]).toMatchObject({
      result: 'quiet',
      reason: 'Pode esperar.',
    })
  })

  test('a model that fails says nothing and is counted', async () => {
    answer = async () => {
      throw new Error('no model')
    }
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(await posts()).toEqual([])
    expect(await stored()).toMatchObject({ asksToday: 1, decisions: [{ result: 'failed' }] })
  })

  test('a finished job survives an unavailable model and is announced only once after recovery', async () => {
    await allow()
    await finish()
    answer = async () => {
      throw new Error('offline')
    }
    await sweepInitiatives(deps())

    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
    expect((await stored()).asksToday).toBe(1)
    answer = async () => ({ speak: true, message: 'Planilha pronta.', reason: 'Pronta.' })
    await sweepInitiatives(deps(at(0.49)))
    expect(prompts).toHaveLength(1)
    await Promise.all([sweepInitiatives(deps(at(0.5))), sweepInitiatives(deps(at(0.5)))])
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Planilha pronta.')
    expect(await posts()).toHaveLength(1)
    expect(await outreachOn(OWNER, DAY)).toBe(1)
    expect(await stored()).toMatchObject({
      asksToday: 2,
      spokenToday: 1,
      decisions: [{ result: 'failed' }, { result: 'spoke' }],
    })
    await sweepInitiatives(deps(at(25)))
    expect(prompts).toHaveLength(2)
    expect(await posts()).toHaveLength(1)
  })

  test('a prolonged outage respects the daily check limit and quiet hours before recovery', async () => {
    await allow()
    await finish()
    answer = async () => {
      throw new Error('offline')
    }
    for (let i = 0; i <= MAX_ASKS_PER_BOT; i++) await sweepInitiatives(deps(at(i / 2)))

    expect(prompts).toHaveLength(MAX_ASKS_PER_BOT)
    expect(await posts()).toEqual([])
    answer = async () => ({ speak: false, reason: 'Pode esperar.' })
    await sweepInitiatives(deps(at(12)))
    expect(prompts).toHaveLength(MAX_ASKS_PER_BOT)
    await sweepInitiatives(deps(at(18)))
    await sweepInitiatives(deps(at(19)))
    expect(prompts).toHaveLength(MAX_ASKS_PER_BOT + 1)
    expect((await stored()).asksToday).toBe(1)
    expect((await stored()).decisions?.at(-1)?.result).toBe('quiet')
    expect(await posts()).toEqual([])
  })

  test('facts whose check keeps failing do not hold back the others, nor each other', async () => {
    await allow()
    await waiting(['q1', 'q2', 'q3'])
    // q1 and q2 fail, q3 is answered, q1 fails again and, the next day, q2 is answered.
    answer = async () => {
      if (![3, 5].includes(prompts.length)) throw new Error('unusable answer')

      return { speak: false, reason: 'Pode esperar.' }
    }
    for (const hours of [0, 0.5, 1, 1.5, 18]) await sweepInitiatives(deps(at(hours)))

    expect(prompts).toHaveLength(5)
    expect((await stored()).seen).toEqual([`waiting:${JOB}:q3`, `waiting:${JOB}:q2`])
  })

  test('a result already posted by the job during an outage is not retried', async () => {
    await allow()
    await finish()
    answer = async () => {
      throw new Error('offline')
    }
    await sweepInitiatives(deps())
    await chatPost(JOB, 0.25)
    answer = async () => SPEAK
    await sweepInitiatives(deps(at(0.5)))
    expect(prompts).toHaveLength(1)
    expect((await posts()).map((post) => post.messageId)).toEqual(['m'])
  })

  test('two servers at once look once', async () => {
    await allow()
    await waiting(['q1'])
    await Promise.all([sweepInitiatives(deps()), sweepInitiatives(deps())])

    expect(prompts).toHaveLength(1)
    expect(await posts()).toHaveLength(1)
  })

  test('turned off while the model was thinking, it says nothing', async () => {
    answer = async () => {
      await initiatives().updateOne({ userId: OWNER }, { $set: { enabled: false } })

      return SPEAK
    }
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(await posts()).toEqual([])
    expect((await stored()).enabled).toBe(false)
  })

  test('quiet hours that begin while the model is thinking hold the message', async () => {
    answer = async () => {
      // 15:00 is now inside them.
      await initiatives().updateOne({ userId: OWNER }, { $set: { quietStart: 14 * 60 } })

      return SPEAK
    }
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('an account erased while the model was thinking leaves no count behind', async () => {
    answer = async () => {
      for (const { eraseAccount } of INITIATIVE_TEAM_DATA) await eraseAccount?.(OWNER)

      return SPEAK
    }
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(prompts).toHaveLength(1)
    expect(await posts()).toEqual([])
    expect(await outreach().countDocuments({ userId: OWNER })).toBe(0)
    expect(await initiatives().countDocuments({ userId: OWNER })).toBe(0)
  })

  test('a day that filled up while the model was thinking sends nothing and holds nothing', async () => {
    answer = async () => {
      for (let i = 0; i < MAX_PER_PERSON; i++)
        await claimOutreach(OWNER, DAY, `other-${String(i)}`, T0)

      return SPEAK
    }
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(await posts()).toEqual([])
    expect((await stored()).pending).toBeUndefined()
    expect((await stored()).decisions).toMatchObject([{ result: 'quiet' }])
    expect(await outreachOn(OWNER, DAY)).toBe(MAX_PER_PERSON)
  })

  test('a chat that opened up, or a Bot that changed, while the model was thinking gets nothing', async () => {
    const members = [{ userId: owner, role: 'ADMIN', joinedAt: T0 }] as never
    const changes = [
      () =>
        agentConversations().updateOne(
          { sessionId: CHAT },
          { $set: { participantIds: [new ObjectId().toHexString()] } },
        ),
      () => agentConversations().updateOne({ sessionId: BOT }, { $set: { public: true } }),
      () => agentConversations().updateOne({ sessionId: BOT }, { $set: { archivedAt: T0 } }),
      () => teams().updateOne({ _id: team }, { $set: { members: [] } }),
      () => deletions().insertOne({ _id: OWNER }),
    ]

    await waiting(['q1'])
    for (const change of changes) {
      const before = await agentConversations().find({ teamId: TEAM }).toArray()

      answer = async () => {
        await change()

        return SPEAK
      }
      await allow()
      await sweepInitiatives(deps())
      await agentConversations().deleteMany({ teamId: TEAM })
      await agentConversations().insertMany(before)
      await teams().updateOne({ _id: team }, { $set: { members } })
      await deletions().deleteOne({ _id: OWNER })
      await initiatives().deleteMany({ userId: OWNER })
    }

    expect(prompts).toHaveLength(changes.length)
    expect(await posts()).toEqual([])
    expect(await outreachOn(OWNER, DAY)).toBe(0)
  })

  test('a server that stopped after posting counts it once and never repeats it', async () => {
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())
    const { messageId } = (await posts())[0]!
    const pending = {
      postId: messageId,
      fact: 'f',
      kind: 'waiting',
      reason: 'r',
      day: DAY,
    } as const

    await initiatives().updateOne(
      { userId: OWNER },
      { $set: { pending, unanswered: 0, spokenToday: 0 } },
    )
    await look((await claimDue(at(1)))!, deps(at(1)))

    expect(await posts()).toHaveLength(1)
    expect(await stored()).toMatchObject({ unanswered: 1, spokenToday: 1 })
    expect((await stored()).pending).toBeUndefined()
  })

  test('an answer clears the wait; the third silence turns it off', async () => {
    await allow({ unanswered: 3, lastSpokenAt: at(-97) })
    await waiting(['q1'])
    await sweepInitiatives(deps())
    expect(await stored()).toMatchObject({ enabled: false, turnedOffAt: T0 })
    expect(prompts).toEqual([])

    await initiatives().deleteMany({ userId: OWNER })
    await allow({ unanswered: 3, lastSpokenAt: at(-97) })
    await agentMessages().insertOne({
      sessionId: CHAT,
      userId: OWNER,
      messageId: 'reply',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'Oi' }],
      metadata: {
        version: 1,
        sender: { type: 'user', id: OWNER, displayName: 'Ana' },
        source: 'app',
        sentAt: at(-90).toISOString(),
      } as never,
      createdAt: at(-90),
      updatedAt: at(-90),
    })
    await sweepInitiatives(deps())
    expect(prompts).toHaveLength(1)
  })

  test('never with someone else in the chat, a public or archived Bot, or a person who left', async () => {
    await allow()
    await waiting(['q1'])
    const tries: [string, Record<string, unknown>][] = [
      [CHAT, { participantIds: [new ObjectId().toHexString()] }],
      [BOT, { public: true }],
      [BOT, { archivedAt: T0 }],
    ]

    for (const [sessionId, $set] of tries) {
      const before = await agentConversations().findOne({ sessionId })

      await agentConversations().updateOne({ sessionId }, { $set })
      await initiatives().updateOne({ userId: OWNER }, { $set: { nextLookAt: new Date(0) } })
      await sweepInitiatives(deps())
      await agentConversations().replaceOne({ sessionId }, before!)
    }
    await teams().updateOne({ _id: team }, { $set: { members: [] } })
    await initiatives().updateOne({ userId: OWNER }, { $set: { nextLookAt: new Date(0) } })
    await sweepInitiatives(deps())
    await teams().updateOne(
      { _id: team },
      { $set: { members: [{ userId: owner, role: 'ADMIN', joinedAt: T0 }] as never } },
    )

    expect(prompts).toEqual([])
  })

  test('a person who asked to delete the account hears nothing, and no model is asked', async () => {
    await deletions().insertOne({ _id: OWNER })
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())

    expect(prompts).toEqual([])
    expect(await posts()).toEqual([])
  })

  test('one daily limit per person, shared by everything that speaks unasked', async () => {
    const claims = await Promise.all(
      Array.from({ length: MAX_PER_PERSON + 4 }, (_, i) =>
        claimOutreach(OWNER, DAY, `other-${String(i)}`, T0),
      ),
    )

    expect(claims.filter(Boolean)).toHaveLength(MAX_PER_PERSON)
    expect(await outreachOn(OWNER, DAY)).toBe(MAX_PER_PERSON)
    await allow()
    await waiting(['q1'])
    await sweepInitiatives(deps())
    expect(prompts).toEqual([])
  })

  test('two Bots turned on in different zones share one day, so never more than the limit', async () => {
    const other = { userId: OWNER, teamId: TEAM, botId: `other-${TEAM}` }
    // 23:30 on the 23rd in São Paulo is already the 24th in Tokyo.
    const late = new Date('2026-12-24T02:30:00Z')
    const hours = { quietStart: 0, quietEnd: 0 }

    await saveInitiative(
      { ...other, botId: BOT },
      { enabled: true, ...hours, timeZone: 'America/Sao_Paulo' },
      late,
    )
    await saveInitiative(other, { enabled: true, ...hours, timeZone: 'Asia/Tokyo' }, late)
    const rows = await initiatives().find({ userId: OWNER }).toArray()

    expect(rows.map(({ timeZone }) => timeZone)).toEqual(['Asia/Tokyo', 'Asia/Tokyo'])
    const claims = await Promise.all(
      rows.flatMap(({ botId, timeZone }) =>
        Array.from({ length: MAX_PER_PERSON }, (_, i) =>
          claimOutreach(OWNER, localDay(late, timeZone), `${botId}-${String(i)}`, late),
        ),
      ),
    )

    expect(claims.filter(Boolean)).toHaveLength(MAX_PER_PERSON)
  })

  describe('what the person chooses', () => {
    let who = OWNER
    let deleting = false
    const routeDeps = (): InitiativeRouteDeps => ({
      ownedBot: (_c, botId) =>
        Promise.resolve(
          botId === BOT && who === OWNER ? { botId, teamId: TEAM, userId: OWNER } : null,
        ),
      deletionPending: () => Promise.resolve(deleting),
      look: deps(),
    })
    const call = async (method: string, path = '', body?: unknown, session = 's') => {
      const response = await createInitiativeRoutes(async (c, next) => {
        c.set('userId', who)
        c.set('sessionId', session)
        await next()
      }, routeDeps())
        .onError(errorHandler)
        .request(`/bots/${BOT}${path}`, {
          method,
          ...(body ? { body: JSON.stringify(body) } : {}),
        })

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const timeZone = 'America/Sao_Paulo'

    beforeEach(() => {
      who = OWNER
      deleting = false
    })

    test('starts off; turning it on makes the Bot due and forgets old silence', async () => {
      expect((await call('GET')).body).toMatchObject({
        available: true,
        enabled: false,
        quietStart: 1320,
        quietEnd: 480,
        limits: { perBot: 4, perPerson: 6 },
        decisions: [],
      })
      await allow({ enabled: false, turnedOffAt: T0, unanswered: 3, lastSpokenAt: at(-1) })
      expect((await call('PUT', '', { enabled: true, timeZone })).body).toMatchObject({
        enabled: true,
        turnedOffAt: null,
      })
      await waiting(['q1'])
      await sweepInitiatives(deps())
      expect((await call('GET')).body).toMatchObject({
        decisions: [{ result: 'spoke', kind: 'waiting', reason: 'Parado.' }],
      })
      const { metadata } = (await posts())[0]!

      expect(parseMessageMetadata(metadata)?.initiative).toEqual({ reason: 'Parado.' })
      // The Bot never reads why the server let it speak.
      expect(attributionHeader('m', metadata)).not.toContain('Parado.')
    })

    test('hours change alone, and a bad hour, zone or field changes nothing', async () => {
      await call('PUT', '', { enabled: true, timeZone })
      expect((await call('PUT', '', { quietStart: 1200, timeZone })).body).toMatchObject({
        enabled: true,
        quietStart: 1200,
        quietEnd: 480,
      })
      for (const bad of [
        { quietStart: 1440, timeZone },
        { enabled: true, timeZone: 'Mars/Base' },
        { enabled: true },
        { timeZone, asksToday: 0 },
      ])
        expect((await call('PUT', '', bad)).status).toBe(422)
      expect(await stored()).toMatchObject({ quietStart: 1200, timeZone })
    })

    test('another person, a Bot or its token, and an account being deleted reach nothing', async () => {
      who = new ObjectId().toHexString()
      expect((await call('GET')).status).toBe(404)
      expect((await call('PUT', '', { enabled: true, timeZone })).status).toBe(404)
      expect((await call('POST', '/test')).status).toBe(404)
      who = OWNER
      expect((await call('PUT', '', { enabled: true, timeZone }, '')).status).toBe(403)
      deleting = true
      expect((await call('PUT', '', { enabled: true, timeZone })).status).toBe(409)
      expect(await initiatives().countDocuments({ userId: OWNER })).toBe(0)
    })

    test('while the account is being deleted it can only be turned off', async () => {
      expect((await call('GET')).body).toMatchObject({ deletionPending: false })
      deleting = true
      expect((await call('GET')).body).toMatchObject({ deletionPending: true })
      expect((await call('PUT', '', { enabled: false, timeZone })).body).toMatchObject({
        deletionPending: true,
        enabled: false,
      })
      expect(await initiatives().countDocuments({ userId: OWNER })).toBe(0)
      await allow()
      expect((await call('PUT', '', { quietStart: 60, timeZone })).status).toBe(409)
      expect((await call('PUT', '', { enabled: false, timeZone })).status).toBe(200)
      expect((await stored()).enabled).toBe(false)
    })

    test('a Bot without a private chat cannot be turned on', async () => {
      await agentConversations().updateOne({ sessionId: BOT }, { $set: { public: true } })

      expect((await call('GET')).body).toMatchObject({ available: false })
      expect((await call('PUT', '', { enabled: true, timeZone })).status).toBe(409)
    })

    test('a test shows the words, sends nothing, and leaves the real message to come', async () => {
      expect((await call('POST', '/test')).status).toBe(409)
      await allow()
      expect((await call('POST', '/test')).body).toEqual({ version: 1, result: 'nothing' })
      await waiting(['q1'])
      expect((await call('POST', '/test')).body).toEqual({
        version: 1,
        result: 'speak',
        reason: 'Parado.',
        message: SPEAK.message,
      })
      expect(await posts()).toEqual([])
      expect(await outreachOn(OWNER, DAY)).toBe(0)
      await sweepInitiatives(deps())
      expect(await posts()).toHaveLength(1)
    })

    test('tests spend the same model calls of the day, even all at once', async () => {
      await allow()
      await waiting(['q1'])
      const tried = await Promise.all(
        Array.from({ length: MAX_ASKS_PER_BOT + 3 }, () => call('POST', '/test')),
      )

      expect(prompts).toHaveLength(MAX_ASKS_PER_BOT)
      expect(tried.filter(({ body }) => body.result === 'limit')).toHaveLength(3)
      await sweepInitiatives(deps())
      expect(await posts()).toEqual([])
    })
  })
})
