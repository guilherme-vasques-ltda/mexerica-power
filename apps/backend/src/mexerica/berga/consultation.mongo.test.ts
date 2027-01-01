// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The consultation pilot over the real bridge and a disposable MongoDB. Made-up data only.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import * as outbound from '@/lib/net/safe-outbound'

import { bridgeFixture } from '../bot-bridge/bridge-test-support'
import { bellSealer, ringDueBells } from '../bot-bridge/bell'
import { bridgeLinks } from '../bot-bridge/store'
import { approveConsultation, previewConsultation } from './consultation-approve'
import { stopBerga } from './dispatch'
import { bergaDispatchDeps } from './dispatch-deps'
import { resumePausedBerga } from './dispatch-pause'
import { bergaRequests, requestView } from './dispatch-store'
import { BERGA_SOURCE } from './marker'
import { createBergaRoutes } from './routes'

import type { BridgeFixture, PairedBot } from '../bot-bridge/bridge-test-support'
import type { BergaRequestDoc, StoredStep } from './dispatch-store'

const testUri = process.env.TEST_MONGODB_URI
const TEXT = 'Revise só o critério de retirada da feira de sábado.'
const ANSWER = 'Confirme o horário de entrega com a equipe da banca.'
const HOUR = 60 * 60_000

describe.skipIf(!testUri)('a Berga step asks one external Agent', () => {
  let bridge: BridgeFixture
  let dots: PairedBot
  let grok: PairedBot
  const flag = config.mexericaBergaConsultation
  const real = { ...bergaDispatchDeps }
  const paid: string[] = []

  beforeAll(async () => {
    bridge = await bridgeFixture(testUri)
    dots = await bridge.pair('dots')
    grok = await bridge.pair('grok')
    for (const name of ['startTurn', 'executeTurn', 'prepareThread', 'pickRoute'] as const)
      Object.assign(bergaDispatchDeps, {
        [name]: () => {
          paid.push(name)

          return Promise.reject(new Error('No run may start here'))
        },
      })
  })
  beforeEach(() => {
    config.mexericaBergaConsultation = true
    paid.length = 0
  })
  afterAll(async () => {
    config.mexericaBergaConsultation = flag
    Object.assign(bergaDispatchDeps, real)
    await bergaRequests().deleteMany({ teamId: bridge.teamId })
    await bridge.clean()
  })

  const scope = () => ({ userId: bridge.userId, teamId: bridge.teamId })

  async function request(steps = 1) {
    const now = new Date()
    const origin = randomUUID()

    await agentConversations().insertOne({
      ...scope(),
      sessionId: origin,
      title: 'Berga',
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      metadata: { source: BERGA_SOURCE },
    })
    const doc: BergaRequestDoc = {
      ...scope(),
      _id: randomUUID(),
      originSessionId: origin,
      turnKey: randomUUID(),
      stepsHash: '',
      locale: 'pt-BR',
      title: 'Feira',
      status: 'running',
      steps: Array.from({ length: steps }, (_, index): StoredStep => ({
        index,
        botId: randomUUID(),
        title: 'Revisar',
        prompt: 'Revisar',
        dependsOn: [],
        key: randomUUID(),
        sessionId: randomUUID(),
        status: 'running',
      })),
      createdAt: now,
      updatedAt: now,
      deadlineAt: new Date(now.getTime() + 2 * HOUR),
    }

    await bergaRequests().insertOne(doc)

    return { id: doc._id, origin }
  }
  const stepOf = async (id: string, index = 0) =>
    (await bergaRequests().findOne({ _id: id }))!.steps[index]!
  const draft = (bot = dots, index = 0, wait = 20 * HOUR) => ({
    index,
    linkId: bot.id,
    channel: bot.channel,
    text: TEXT,
    answerBy: new Date(Date.now() + wait),
  })
  const preview = async (id: string, bot = dots, index = 0) =>
    (await previewConsultation(scope(), id, draft(bot, index))).steps[index]!.consultation!
  const approve = (id: string, consultation: string, index = 0) =>
    approveConsultation(scope(), id, { index, id: consultation })
  const fetched = async (bot = dots) => (await bot.client.checkIn()).waiting

  async function pickedUp(bot = dots) {
    const { id, origin } = await request()

    await approve(id, (await preview(id, bot)).id)
    const [question] = await fetched(bot)

    return { id, origin, question: question!.request_id }
  }
  const refusal = (work: Promise<unknown>) =>
    work.then(
      () => 'accepted',
      (error: { code?: string }) => error.code,
    )

  test('only the approved excerpt leaves, and a late answer returns once to its own step', async () => {
    const { id } = await request(2)
    const shown = await preview(id, dots, 1)

    expect(shown).toMatchObject({
      to: 'Dots',
      text: TEXT,
      conversation: { id: dots.channel, title: 'dots', kind: 'direct' },
    })
    expect(await fetched()).toEqual([])
    const approved = await approve(id, shown.id, 1)

    expect(approved.steps[1]!.consultation!.approvedAt).toBeString()
    await Promise.all([approve(id, shown.id, 1), approve(id, shown.id, 1)])
    const waiting = await fetched()

    expect(waiting.map(({ text }) => text)).toEqual([TEXT])
    const question = waiting[0]!.request_id
    const link = await bridgeLinks().findOne({ _id: dots.id })
    const turn = link!.turns.find((item) => item.id === question)!

    // The deadline is the approved one, before and after the pickup.
    expect(turn.expiresAt.toISOString()).toBe(shown.answerBy)
    await bergaRequests().updateOne(
      { _id: id },
      { $set: { status: 'done', 'steps.0.status': 'done', 'steps.1.status': 'done' } },
    )
    const before = await stepOf(id, 1)

    expect(await dots.client.reply(question, ANSWER)).toBe('applied')
    expect(await dots.client.reply(question, ANSWER)).toBe('duplicate')
    expect(await dots.client.reply(question, 'Outra resposta')).toBe('conflict')
    const { consultation, ...rest } = await stepOf(id, 1)
    const { consultation: _, ...untouched } = before

    expect(consultation!.answer).toMatchObject({ text: ANSWER, late: true })
    expect(rest).toEqual(untouched)
    expect((await stepOf(id, 0)).consultation).toBeUndefined()
    expect(
      (await bridge.replies(dots.channel)).filter((item) => item.id === question),
    ).toHaveLength(1)
    expect(paid).toEqual([])
    const doc = (await bergaRequests().findOne({ _id: id }))!

    expect(JSON.stringify(requestView(doc, 'model'))).not.toContain(ANSWER)
    expect(requestView(doc).steps[1]!.consultation!.answer!.text).toBe(ANSWER)
  })

  test('answers out of order each find their own step', async () => {
    const first = await request()
    const second = await request()

    await approve(first.id, (await preview(first.id)).id)
    await approve(second.id, (await preview(second.id, grok)).id)
    const [a] = await fetched()
    const [b] = await fetched(grok)

    expect(await dots.client.reply(b!.request_id, 'x')).toBe('rejected')
    expect(await grok.client.reply(b!.request_id, 'da Grok')).toBe('applied')
    expect(await dots.client.reply(a!.request_id, 'do Dots')).toBe('applied')
    expect((await stepOf(first.id)).consultation!.answer).toMatchObject({
      text: 'do Dots',
      late: false,
    })
    expect((await stepOf(second.id)).consultation!.answer!.text).toBe('da Grok')
  })

  test('a changed preview, another person and a closed step cannot be approved', async () => {
    const { id } = await request()
    const old = await preview(id)
    const fresh = await preview(id)

    expect(await refusal(approve(id, old.id))).toBe('berga_consultation_changed')
    expect(
      await refusal(
        approveConsultation({ ...scope(), userId: randomUUID() }, id, { index: 0, id: fresh.id }),
      ),
    ).toBe('berga_request_not_found')
    await bergaRequests().updateOne({ _id: id }, { $set: { pausedAt: new Date() } })
    expect(await refusal(approve(id, fresh.id))).toBe('berga_consultation_refused')
    await bergaRequests().updateOne({ _id: id }, { $unset: { pausedAt: '' } })
    await approve(id, fresh.id)
    expect(await refusal(preview(id))).toBe('berga_consultation_changed')
    const other = (await request()).id

    expect(await refusal(previewConsultation(scope(), other, draft(dots, 0, -1)))).toBe(
      'berga_consultation_refused',
    )
    expect(await refusal(previewConsultation(scope(), other, draft(dots, 0, 8 * 24 * HOUR)))).toBe(
      'berga_consultation_refused',
    )
    const [question] = await fetched()

    expect(await dots.client.reply(question!.request_id, ANSWER)).toBe('applied')
  })

  test('a paused request keeps the question back until it goes on', async () => {
    const { id } = await request()

    await approve(id, (await preview(id)).id)
    await bergaRequests().updateOne({ _id: id }, { $set: { pausedAt: new Date() } })
    const room = await grok.room('Sala da feira')
    const inRoom = await request()
    const asked = await previewConsultation(scope(), inRoom.id, { ...draft(grok), channel: room })

    await approve(inRoom.id, asked.steps[0]!.consultation!.id)
    expect((await grok.client.checkIn()).pending_rooms).toHaveLength(1)
    await bergaRequests().updateOne({ _id: inRoom.id }, { $set: { pausedAt: new Date() } })
    expect((await grok.client.checkIn()).pending_rooms).toBeUndefined()
    // An ordinary question behind it still goes out.
    const plain = await dots.ask('Pergunta comum')

    expect((await dots.client.pull()).request!.id).toBe(plain.id)
    expect(await dots.client.reply(plain.id, 'ok')).toBe('applied')
    expect(await fetched()).toEqual([])
    await bergaRequests().updateOne({ _id: id }, { $unset: { pausedAt: '' } })
    const [question] = await fetched()

    expect(question!.text).toBe(TEXT)
    expect(await dots.client.reply(question!.request_id, ANSWER)).toBe('applied')
  })

  test.each([
    [
      'a stopped request',
      (id: string) => bergaRequests().updateOne({ _id: id }, { $set: { status: 'stopped' } }),
    ],
    [
      'a stopped step',
      (id: string) =>
        bergaRequests().updateOne({ _id: id }, { $set: { 'steps.0.status': 'stopped' } }),
    ],
    [
      'an archived origin',
      (_: string, origin: string) =>
        agentConversations().updateOne({ sessionId: origin }, { $set: { archivedAt: new Date() } }),
    ],
    [
      'the pilot switched off',
      () => {
        config.mexericaBergaConsultation = false
      },
    ],
  ] as const)('%s refuses the pickup and the answer', async (_name, change) => {
    const waiting = await request()

    await approve(waiting.id, (await preview(waiting.id, grok)).id)
    const taken = await pickedUp()

    await change(waiting.id, waiting.origin)
    await change(taken.id, taken.origin)
    expect(await fetched(grok)).toEqual([])
    expect(await dots.client.reply(taken.question, ANSWER)).toBe('rejected')
    expect((await stepOf(taken.id)).consultation!.answer).toBeUndefined()
    expect((await bridge.replies(dots.channel)).some((item) => item.id === taken.question)).toBe(
      false,
    )
    await bridgeLinks().updateMany({ teamId: bridge.teamId }, { $set: { turns: [] } })
  })

  test('past the approved deadline nothing is accepted', async () => {
    const { id, question } = await pickedUp()

    await bridgeLinks().updateOne(
      { _id: dots.id },
      { $set: { 'turns.$[target].expiresAt': new Date(Date.now() - 1) } },
      { arrayFilters: [{ 'target.id': question }] },
    )
    expect(await dots.client.reply(question, ANSWER)).toBe('rejected')
    expect((await stepOf(id)).consultation!.answer).toBeUndefined()
    // Nothing can come back any more, so the step may ask again.
    const again = await preview(id)

    await approve(id, again.id)
    const [fresh] = await fetched()

    expect(await dots.client.reply(question, ANSWER)).toBe('rejected')
    expect(await dots.client.reply(fresh!.request_id, ANSWER)).toBe('applied')
    expect(await refusal(preview(id))).toBe('berga_consultation_changed')
  })

  test('stopping the request takes its question out of the queue', async () => {
    const { id, question } = await pickedUp()

    await stopBerga(scope(), id)
    const link = await bridgeLinks().findOne({ _id: dots.id })

    expect(link!.turns.find((turn) => turn.id === question)!.state).toBe('canceled')
    expect(await dots.client.reply(question, ANSWER)).toBe('rejected')
  })

  test('a paused request does not ring Grok, and going on rings it', async () => {
    process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '11'.repeat(32)
    const rung: string[] = []
    const post = spyOn(outbound, 'pinnedFetch').mockImplementation((url) => {
      rung.push(url)

      return Promise.resolve(new Response(null, { status: 200 }))
    })
    const pausedAt = new Date()
    const sweep = () => ringDueBells([], undefined, [scope()])
    const { id } = await request()
    const { sessionId, botId } = await stepOf(id)

    // The step's own job is under way, so going on has nothing to start.
    await agentConversations().insertOne({
      ...scope(),
      sessionId,
      parentSessionId: botId,
      title: 'Revisar',
      firstMessage: '',
      createdAt: pausedAt,
      lastActiveAt: pausedAt,
      messageCount: 1,
    })

    try {
      await bridgeLinks().updateOne(
        { _id: grok.id },
        {
          $set: {
            turns: [],
            bell: { url: 'https://grok.com/r/fixture', key: bellSealer.seal('k'.repeat(24)) },
          },
        },
      )
      await approve(id, (await preview(id, grok)).id)
      await bergaRequests().updateOne({ _id: id }, { $set: { pausedAt, pauseRevision: 1 } })
      await sweep()
      const { bell } = (await bridgeLinks().findOne({ _id: grok.id }))!

      expect(rung).toEqual([])
      expect(bell!.dueAt).toBeUndefined()
      expect(bell!.missedAt).toBeUndefined()
      await resumePausedBerga(scope(), id, 1)
      await sweep()
      expect(rung).toEqual(['https://grok.com/r/fixture'])
      expect((await fetched(grok)).map(({ text }) => text)).toEqual([TEXT])
    } finally {
      post.mockRestore()
      await bridgeLinks().updateOne({ _id: grok.id }, { $unset: { bell: '' }, $set: { turns: [] } })
    }
  })

  test('revoking the connection ends the question', async () => {
    const muse = await bridge.pair('muse')
    const { id } = await request()

    await approve(id, (await preview(id, muse)).id)
    const [question] = await fetched(muse)

    await bridge.owner({ kind: 'revoke', id: muse.id })
    expect(await refusal(muse.client.reply(question!.request_id, ANSWER))).not.toBe('accepted')
    expect((await stepOf(id)).consultation!.answer).toBeUndefined()
    const next = await request()

    expect(await refusal(preview(next.id, muse))).toBe('berga_consultation_refused')
  })

  test('the routes are off by default and never open to an agent', async () => {
    const call = (agentRun: boolean, id: string) => {
      const app = new Hono<{ Variables: Record<string, unknown> }>()

      app.use('*', async (c, next) => {
        c.set('userId', bridge.userId)
        c.set('teamId', bridge.teamId)
        c.set('sessionId', 's')
        if (agentRun) c.set('agentRun', true)
        await next()
      })
      app.route('/', createBergaRoutes() as never)
      app.onError((error, c) => c.json({}, (error as { status?: 403 }).status ?? 403))

      return app.request(`/requests/${id}/consultation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft()),
      })
    }
    const { id } = await request()

    expect(flag).toBe(false)
    expect((await call(true, id)).status).toBe(403)
    expect((await call(false, id)).status).toBe(200)
    config.mexericaBergaConsultation = false
    expect((await call(false, id)).status).toBe(404)
  })
})
