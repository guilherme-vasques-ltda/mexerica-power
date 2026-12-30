import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'

import { proposals } from '../proposal-store'
import { machine, routingTeam, useMachines } from '../routing-test-support'

import { specialistCatalog } from './eligibility'
import { createSpecialistRoutes } from './routes'
import { answerSpecialist, specialistDelivery, specialistView } from './service'
import { deliverOnce, receipts, reserve } from './store'

import type { BergaBot } from '../routing-catalog'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

describe.skipIf(!process.env.TEST_MONGODB_URI)('Reviewed specialist handoff', () => {
  const { scope, teamId, userId, mateId, bot } = routingTeam()
  const original = { ...specialistDelivery }
  const catalog = specialistCatalog.catalogBerga
  const prompt = 'Ajude na negociação. Prazo sexta. Referência privada Caderno49.'
  const edited = 'Ajude na negociação. Prazo sexta.'
  const sell = {
    title: 'Vendas',
    avatar: 'vendoca',
    generalAccess: 'none' as const,
    instructions: 'Always compare the concession with a second option.',
  }
  const now = new Date()

  beforeAll(async () => {
    await db()
      .collection('teams')
      .insertOne({
        _id: new ObjectId(teamId),
        ownerID: new ObjectId(userId),
        name: 'Fictitious team',
        createdAt: now,
        members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR' }],
      })
    specialistCatalog.catalogBerga = async (asked, options) => {
      expect(asked).toEqual(scope)
      expect(options?.forAgent).toBe(true)

      return (
        await agentConversations()
          .find({ teamId, avatar: { $exists: true } })
          .toArray()
      ).map((row): BergaBot => ({
        botId: row.sessionId,
        name: row.title,
        summary: row.title,
        ready: Boolean(row.runtimeId),
        busy: false,
        owned: row.userId === userId,
        capabilities: [],
        access: row.userId === userId ? 'delegate' : 'group',
        checkedAt: now.toISOString(),
      }))
    }
  })

  afterEach(async () => {
    Object.assign(specialistDelivery, original)
    await receipts().deleteMany(scope)
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
  })

  afterAll(() => {
    specialistCatalog.catalogBerga = catalog
  })

  async function message(sessionId: string, text = prompt, index = 1, extra: unknown[] = []) {
    await agentMessages().insertOne({
      userId,
      sessionId,
      messageId: randomUUID(),
      index,
      role: 'user',
      parts: [{ type: 'text', text }, ...extra],
      createdAt: now,
      updatedAt: now,
      metadata: {
        version: 1,
        sender: { type: 'user', id: userId, displayName: 'Owner' },
        source: 'nuphos',
        sentAt: now.toISOString(),
      },
    })
  }

  async function fixtures({ direct = false, berga = false } = {}) {
    useMachines([machine('cloud', 'Test machine')])
    const source = await bot({
      title: berga ? 'Berga' : 'Inbox',
      generalAccess: 'none',
      ...(berga ? { avatar: undefined, metadata: { source: 'agent.berga' } } : {}),
    })
    const target = await bot(sell)
    const chat = direct
      ? await bot({
          avatar: undefined,
          kind: 'channel',
          generalAccess: 'none',
          agentSessionIds: [source.sessionId],
        })
      : source

    await message(chat.sessionId, 'Older fact only the Inbox knows.', 0)
    await message(chat.sessionId)

    return { source, target, chat }
  }

  async function offer(chat: AgentConversation) {
    const { suggestion } = await specialistView(scope, chat.sessionId, 'pt-BR')

    expect(suggestion?.reason).toBe('sales')
    if (!suggestion) throw new Error('Expected a specialist suggestion')

    return { id: suggestion.id, botId: suggestion.botId, locale: 'pt-BR' }
  }

  test('Continuing with Vendas starts nothing, opens one draft and never receives the text', async () => {
    const { chat, target } = await fixtures({ direct: true })
    const before = await agentConversations().countDocuments({ teamId })

    specialistDelivery.consult = async () => {
      throw new Error('unexpected delivery')
    }
    const choice = { ...(await offer(chat)), action: 'continue' as const }

    expect(choice.botId).toBe(target.sessionId)
    expect(await receipts().findOne(scope)).toBeNull()
    const answers = await Promise.allSettled([
      answerSpecialist(scope, chat.sessionId, choice),
      answerSpecialist(scope, chat.sessionId, choice),
    ])

    expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(await agentConversations().countDocuments({ teamId })).toBe(before)
    expect(JSON.stringify(await receipts().find(scope).toArray())).not.toContain('Caderno49')
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({ answered: true })
  }, 25_000)

  test('Consultation from Berga uses the existing result delivery and stays in the origin', async () => {
    const { source, target, chat } = await fixtures({ berga: true })
    let calls = 0

    specialistDelivery.consult = async (actor, key, steps, kept, delivery) => {
      calls++
      expect(actor.sessionId).toBe(source.sessionId)
      expect(key).toMatch(/^specialist:/u)
      expect(steps).toEqual([{ botId: target.sessionId, title: target.title, prompt: edited }])
      expect(kept).toBeUndefined()
      expect(delivery?.returnToOrigin).toBe(true)

      return {} as Awaited<ReturnType<typeof original.consult>>
    }
    const choice = { ...(await offer(chat)), action: 'consult' as const, reviewed: edited }

    await answerSpecialist(scope, chat.sessionId, choice)
    await answerSpecialist(scope, chat.sessionId, choice)
    expect(calls).toBe(1)
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({ answered: true })
  })

  test('A tied suggestion stays quiet and foreign, public and reserved candidates stay out', async () => {
    const { chat, target } = await fixtures()
    const rival = await bot(sell)

    await bot({ ...sell, userId: mateId, public: true })
    await bot({ ...sell, teamId: randomUUID() })
    await bot({ ...sell, public: true })
    await bot({ ...sell, reservedFromBots: true })
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
    await agentConversations().deleteOne({ sessionId: rival.sessionId })
    expect((await offer(chat)).botId).toBe(target.sessionId)
    await agentConversations().deleteOne({ sessionId: target.sessionId })
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
  })

  test('Changing an account, adding an attachment or using a group never offers a transfer', async () => {
    const { chat } = await fixtures({ direct: true })

    await message(chat.sessionId, 'A negociação está na conta do cliente.', 2)
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
    await message(chat.sessionId, prompt, 3, [
      { type: 'file', url: 'https://example.invalid/fictitious' },
    ])
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
    await message(chat.sessionId, prompt, 4)
    await agentConversations().updateOne({ sessionId: chat.sessionId }, { $set: { group: true } })
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
    expect(await receipts().countDocuments(scope)).toBe(0)
  })

  test('Revocation during review and suspected secrets fail before delivery', async () => {
    const { chat, target } = await fixtures()
    const choice = { ...(await offer(chat)), action: 'consult' as const, reviewed: edited }

    specialistDelivery.consult = async () => {
      throw new Error('unexpected delivery')
    }

    await expect(
      answerSpecialist(scope, chat.sessionId, {
        ...choice,
        reviewed: 'Ajude com a negociação. Senha: Ficticia47!',
      }),
    ).rejects.toMatchObject({ code: 'specialist_excerpt_invalid' })
    await agentConversations().updateOne(
      { sessionId: target.sessionId },
      { $set: { reservedFromBots: true } },
    )
    await expect(answerSpecialist(scope, chat.sessionId, choice)).rejects.toMatchObject({
      code: 'specialist_suggestion_changed',
    })
    const { reviewed: _reviewed, ...rest } = choice

    await expect(
      answerSpecialist(scope, chat.sessionId, { ...rest, action: 'continue' }),
    ).rejects.toMatchObject({ code: 'specialist_suggestion_changed' })
    expect(await receipts().countDocuments(scope)).toBe(0)
  })

  test('Dismiss suppresses the same request and an unconfirmed consultation repeats only its own text', async () => {
    const { chat } = await fixtures()

    await answerSpecialist(scope, chat.sessionId, { ...(await offer(chat)), action: 'dismiss' })
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({ answered: true })
    await message(chat.sessionId, 'Precisamos negociar prazo de segunda.', 2)

    const keys: string[] = []

    specialistDelivery.consult = async (_actor, key) => {
      keys.push(key)
      if (keys.length === 1) throw new Error('Fictitious transport failure')

      return {} as Awaited<ReturnType<typeof original.consult>>
    }
    const choice = { ...(await offer(chat)), action: 'consult' as const, reviewed: edited }

    await expect(answerSpecialist(scope, chat.sessionId, choice)).rejects.toMatchObject({
      code: 'specialist_unconfirmed',
    })
    await expect(
      answerSpecialist(scope, chat.sessionId, { ...choice, reviewed: 'Negociar outro prazo.' }),
    ).rejects.toMatchObject({ code: 'specialist_suggestion_changed' })
    await answerSpecialist(scope, chat.sessionId, choice)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
  })

  test('A consultation refused before it starts can be revised', async () => {
    const { chat } = await fixtures()
    const choice = { ...(await offer(chat)), action: 'consult' as const, reviewed: edited }

    specialistDelivery.consult = async () => {
      throw new AppError(429, 'berga_requests_limit', 'Wait for one to finish.')
    }
    await expect(answerSpecialist(scope, chat.sessionId, choice)).rejects.toMatchObject({
      code: 'berga_requests_limit',
    })
    expect(await receipts().countDocuments(scope)).toBe(0)

    specialistDelivery.consult = async () => ({}) as Awaited<ReturnType<typeof original.consult>>
    await answerSpecialist(scope, chat.sessionId, { ...choice, reviewed: 'Negociar outro prazo.' })
    expect(await receipts().countDocuments({ ...scope, done: true })).toBe(1)
  })

  test("The Agent's own proposal for the request leaves no second offer", async () => {
    const { source, target, chat } = await fixtures({ direct: true })
    const choice = { ...(await offer(chat)), action: 'continue' as const }
    const proposal = {
      ...scope,
      _id: randomUUID(),
      locale: 'pt-BR',
      originSessionId: source.sessionId,
      originChannelId: chat.sessionId,
      action: {
        kind: 'handoff' as const,
        botId: target.sessionId,
        title: 'Vendas',
        prompt: 'Negociar',
      },
      name: target.title,
      newBotId: randomUUID(),
      createdAt: new Date(now.getTime() + 1000),
      expiresAt: new Date(now.getTime() + 86_400_000),
    }

    await proposals().insertOne(proposal)
    try {
      expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
      await expect(answerSpecialist(scope, chat.sessionId, choice)).rejects.toMatchObject({
        code: 'specialist_suggestion_changed',
      })
      // An older proposal belongs to an earlier request.
      await proposals().updateOne(
        { _id: proposal._id },
        { $set: { createdAt: new Date(now.getTime() - 1000) } },
      )
      expect((await offer(chat)).botId).toBe(target.sessionId)
    } finally {
      await proposals().deleteOne({ _id: proposal._id })
    }
  })

  test('A pre-delivery failure permits revision or dismissal and an uncertain delivery keeps the same text', async () => {
    const base = {
      ...scope,
      _id: randomUUID(),
      sessionId: randomUUID(),
      botId: randomUUID(),
      createdAt: now,
      done: false,
    }
    const choice = { ...base, decision: 'consult' as const, reviewedHash: 'first' }
    const prepared = await reserve(choice)
    const failed = new Error('Fictitious failure')

    await expect(
      deliverOnce(prepared, async () => {
        throw failed
      }),
    ).rejects.toBe(failed)
    const revised = await reserve({ ...choice, reviewedHash: 'reviewed' })

    await expect(
      deliverOnce(revised, async (aboutToSend) => {
        await aboutToSend()
        throw failed
      }),
    ).rejects.toBe(failed)
    await expect(reserve({ ...base, decision: 'dismiss', done: true })).rejects.toMatchObject({
      code: 'specialist_suggestion_changed',
    })
    expect((await reserve({ ...choice, reviewedHash: 'reviewed' })).done).toBe(false)
  })

  test('The HTTP route refuses an agent caller and extra content fields', async () => {
    const { chat } = await fixtures()
    const choice = { ...(await offer(chat)), action: 'consult', reviewed: edited }
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('userId', userId)
      c.set('sessionId', 'signed-in-test')
      if (c.req.header('X-Test-Agent')) c.set('agentRun', true)
      await next()
    })
    app.route('/', createSpecialistRoutes())

    expect(
      (await app.request(`/${chat.sessionId}`, { headers: { 'X-Test-Agent': '1' } })).status,
    ).toBe(403)
    expect(
      (
        await app.request(`/${chat.sessionId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...choice, attachments: [] }),
        })
      ).status,
    ).toBe(400)
    // The text of a continuation stays on the computer: the server refuses to receive it.
    expect(
      (
        await app.request(`/${chat.sessionId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...choice, action: 'continue' }),
        })
      ).status,
    ).toBe(400)
  })
})
