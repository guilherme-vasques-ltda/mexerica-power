import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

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

  test('Inbox to Vendas sends only approved text, once, with a durable return to Inbox', async () => {
    const { source, chat, target } = await fixtures({ direct: true })
    const sent: { id: string; text: string; destination: string }[] = []

    specialistDelivery.start = async (data, task, text) => {
      expect(data).not.toHaveProperty('speaksIn')
      expect(task.parentSessionId).toBe(target.sessionId)
      expect(task.generalAccess).toBe('none')
      expect(task.instructions).toContain(sell.instructions)
      expect(task.instructions).not.toContain('Caderno49')
      sent.push({ id: data.messageId, text, destination: data.targetSessionId })

      return { status: 'started', run: Promise.resolve(undefined) }
    }
    const choice = { ...(await offer(chat)), action: 'continue' as const, reviewed: edited }

    expect(sent).toHaveLength(0)
    expect(await receipts().findOne(scope)).toBeNull()
    await Promise.allSettled([
      answerSpecialist(scope, chat.sessionId, choice),
      answerSpecialist(scope, chat.sessionId, choice),
    ])
    const answer = await answerSpecialist(scope, chat.sessionId, choice)

    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toBe(edited)
    expect(answer.destinationId).toBe(sent[0]?.destination)
    expect(
      await agentConversations().countDocuments({ ...scope, parentSessionId: target.sessionId }),
    ).toBe(1)
    expect(await specialistView(scope, answer.destinationId!, 'pt-BR')).toEqual({
      origin: { sessionId: chat.sessionId, name: source.title },
    })
    expect(await receipts().findOne(scope)).not.toHaveProperty('reviewed')
    expect(JSON.stringify(await receipts().findOne(scope))).not.toContain('Caderno49')
    expect(
      await answerSpecialist(scope, answer.destinationId!, choice).catch((err) => err.code),
    ).toBe('specialist_suggestion_changed')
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

    expect(await answerSpecialist(scope, chat.sessionId, choice)).toEqual({
      destinationId: undefined,
    })
    await answerSpecialist(scope, chat.sessionId, choice)
    expect(calls).toBe(1)
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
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
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({ origin: undefined })
    expect(await receipts().countDocuments(scope)).toBe(0)
  })

  test('Revocation during review and suspected secrets fail before delivery', async () => {
    const { chat, target } = await fixtures()
    const choice = { ...(await offer(chat)), action: 'continue' as const, reviewed: edited }

    specialistDelivery.start = async () => {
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
    expect(await receipts().countDocuments(scope)).toBe(0)
  })

  test('Dismiss suppresses the same request and a failed send retries the same destination', async () => {
    const { chat } = await fixtures()

    await answerSpecialist(scope, chat.sessionId, { ...(await offer(chat)), action: 'dismiss' })
    expect(await specialistView(scope, chat.sessionId, 'pt-BR')).toEqual({})
    await message(chat.sessionId, 'Precisamos negociar prazo de segunda.', 2)

    const ids: string[] = []

    specialistDelivery.start = async (data) => {
      ids.push(data.targetSessionId)
      if (ids.length === 1) throw new Error('Fictitious transport failure')

      return { status: 'started', run: Promise.resolve(undefined) }
    }
    const choice = { ...(await offer(chat)), action: 'continue' as const, reviewed: edited }

    await expect(answerSpecialist(scope, chat.sessionId, choice)).rejects.toThrow(
      'Fictitious transport failure',
    )
    const { destinationId } = await answerSpecialist(scope, chat.sessionId, choice)

    if (!destinationId) throw new Error('Expected a specialist conversation')
    expect(ids).toEqual([destinationId, destinationId])
    expect(await agentConversations().countDocuments({ ...scope, sessionId: destinationId })).toBe(
      1,
    )
  })

  test('A pre-delivery failure permits revision or dismissal and an uncertain delivery keeps the same text', async () => {
    const base = {
      ...scope,
      _id: randomUUID(),
      sessionId: randomUUID(),
      botId: randomUUID(),
      done: false,
    }
    const choice = { ...base, decision: 'continue' as const, reviewedHash: 'first' }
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
    const choice = { ...(await offer(chat)), action: 'continue', reviewed: edited }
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
  })
})
