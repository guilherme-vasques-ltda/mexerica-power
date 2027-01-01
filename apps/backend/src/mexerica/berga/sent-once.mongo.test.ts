// What a step asked again may do outside, against a real MongoDB: ten stalls, no action twice.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { threadReminderId } from '@/lib/agent/thread-report-notice'
import { closeDb, connectDb } from '@/lib/db'

import { mcpHeldAgain } from '../destinations/mcp'
import { finishTurnPause, openTurnPause, settleTurnPause, turnPauses } from '../turn-pause/store'

import { attemptBrief, retryBrief } from './dispatch-brief'
import { reserveResume } from './dispatch-slots'
import { bergaRequests } from './dispatch-store'
import { resumeCrashedStep } from './run-crash'
import { noteBergaRunEnd } from './run-crash-hook'
import { heldAgain, sentOnceDeps } from './sent-once'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { CardOutcome } from '../computer-access/access-card'

const USER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const realCard = sentOnceDeps.card
const lines: string[] = []
const answers = (outcome: CardOutcome) => {
  sentOnceDeps.card = (_who, line) => {
    lines.push(line)

    return Promise.resolve(outcome)
  }
}

async function open(step: Partial<StoredStep> = {}, extra: Partial<BergaRequestDoc> = {}) {
  const sessionId = crypto.randomUUID()
  const now = new Date()

  await bergaRequests().insertOne({
    _id: crypto.randomUUID(),
    userId: USER,
    teamId: TEAM,
    originSessionId: 'berga',
    turnKey: 'turn',
    stepsHash: '',
    locale: 'pt-BR',
    title: 'Shop',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    deadlineAt: new Date(now.getTime() + 60_000),
    steps: [
      {
        index: 0,
        botId: 'shop',
        title: 'Shop',
        prompt: 'x',
        dependsOn: [],
        key: `key-${sessionId}`,
        sessionId,
        status: 'running',
        ...step,
      },
    ],
    ...extra,
  })

  return sessionId
}
const stepOf = async (sessionId: string) =>
  (await bergaRequests().findOne({ 'steps.sessionId': sessionId }))!.steps[0]!
const stall = async (sessionId: string) => {
  await Bun.sleep(2)
  await bergaRequests().updateOne(
    { 'steps.sessionId': sessionId },
    { $set: { 'steps.0.retriedAt': new Date() } },
  )
  await Bun.sleep(2)
}

/** The Task's run ends unexpectedly, as the turn reports it. */
const crash = async (sessionId: string, noted: (step: StoredStep) => boolean) => {
  await Bun.sleep(2)
  noteBergaRunEnd({ userId: USER, teamId: TEAM, sessionId }, 'error')
  while (!noted(await stepOf(sessionId))) await Bun.sleep(5)
  await Bun.sleep(2)
}

const ACTIONS: [string, Record<string, unknown>, Record<string, unknown>][] = [
  [
    'send_email',
    { to: 'ana@acme.test', body: 'Friday.' },
    { body: 'It is Friday.', to: 'Ana <ana@acme.test>' },
  ],
  ['publish_post', { title: 'Hours' }, { title: 'New hours' }],
  ['pay_invoice', { payee: 'Sol', invoice: '4512' }, { invoice: '4512', payee: 'Sol Ltd' }],
  ['GMAIL_SEND_EMAIL', { recipient_email: 'rui@acme.test' }, { recipient_email: 'rui@acme.test' }],
  ['slack_post_message', { channel: 'sales', text: 'Done' }, { channel: 'C01', text: 'All done' }],
]

describe.skipIf(!process.env.TEST_MONGODB_URI)('a step asked again, with MongoDB', () => {
  beforeAll(connectDb)
  afterEach(async () => {
    lines.length = 0
    sentOnceDeps.card = realCard
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().deleteMany({ userId: USER })
    await agentMessages().deleteMany({ userId: USER })
    await turnPauses().deleteMany({ ownerUserId: USER })
  })
  afterAll(closeDb)

  test('ten stalls repeat nothing when the person does not approve', async () => {
    let done = 0

    for (const outcome of ['unanswered', 'rejected'] as const)
      for (const [tool, first, next] of ACTIONS) {
        answers(outcome)
        const who = { userId: USER, sessionId: await open() }

        if (!(await heldAgain(who, tool, first))) done++
        await stall(who.sessionId)
        if (!(await heldAgain(who, tool, next))) done++
        // Asking once more in the same attempt is refused without another card.
        if (!(await heldAgain(who, tool, next))) done++
      }

    expect(done).toBe(10)
    expect(lines).toHaveLength(10)
  })

  test('a yes lets it go once, and the card says it may have been done', async () => {
    answers('approved')
    const who = { userId: USER, sessionId: await open() }

    await heldAgain(who, 'send_email', { to: 'ana@acme.test', token: 'abc' })
    await stall(who.sessionId)
    expect(
      await heldAgain(who, 'send_email', { to: 'ana@acme.test', token: 'abc' }),
    ).toBeUndefined()
    expect(lines[0]).toStartWith('The Agent may already have done this before it stopped.')
    expect(lines[0]).toContain('ana@acme.test')
    expect(lines[0]).not.toContain('abc')
  })

  test('what is new in the retry, and all of the first attempt, goes without a card', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }

    for (const to of ['a@acme.test', 'a@acme.test'])
      expect(await heldAgain(who, 'send_email', { to })).toBeUndefined()
    await stall(who.sessionId)
    expect(await heldAgain(who, 'send_email', { to: 'b@acme.test' })).toBeUndefined()
    expect(lines).toEqual([])
  })

  test('another attempt of a repeating step is held like a retry', async () => {
    answers('rejected')
    const startedAt = new Date(Date.now() - 60_000)
    const who = {
      userId: USER,
      sessionId: await open({
        repeat: {
          phase: 'working',
          attempts: [{ startedAt }],
          misses: 0,
          deadlineAt: new Date(),
        } as never,
      }),
    }

    await heldAgain(who, 'publish_post', { title: 'a' })
    await Bun.sleep(2)
    await bergaRequests().updateOne(
      { 'steps.sessionId': who.sessionId },
      { $push: { 'steps.0.repeat.attempts': { startedAt: new Date() } } as never },
    )
    expect(await heldAgain(who, 'publish_post', { title: 'b' })).toContain('Not done')
  })

  test('the reminder a silent turn gets holds the same things, before any retry', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }

    await heldAgain(who, 'pay_invoice', { invoice: '1' })
    await Bun.sleep(2)
    await agentMessages().insertOne({
      sessionId: who.sessionId,
      userId: USER,
      index: 1,
      role: 'user',
      messageId: threadReminderId(who.sessionId, 'delegation'),
      parts: [],
      createdAt: new Date(),
    } as never)
    await Bun.sleep(2)
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
  })

  test('a run that ended unexpectedly holds them too, down and after it runs again', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }

    await heldAgain(who, 'pay_invoice', { invoice: '1' })
    await crash(who.sessionId, (step) => step.status === 'failed')
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
    const doc = (await bergaRequests().findOne({ 'steps.sessionId': who.sessionId }))!

    expect(await resumeCrashedStep(doc, doc.steps[0]!)).toBe(true)
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
  })

  test('so does one that ended while its request was paused or stopping', async () => {
    answers('rejected')
    for (const state of ['pausedAt', 'stopRequestedAt']) {
      const who = { userId: USER, sessionId: await open() }
      const request = { 'steps.sessionId': who.sessionId }

      await heldAgain(who, 'pay_invoice', { invoice: '1' })
      await bergaRequests().updateOne(request, { $set: { [state]: new Date() } })
      await crash(who.sessionId, (step) => Boolean(step.lastCrashAt))
      await bergaRequests().updateOne(request, { $unset: { [state]: '' } })
      expect((await stepOf(who.sessionId)).status).toBe('running')
      expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
    }
  })

  test('a request paused and resumed holds them too, with no crash in between', async () => {
    answers('rejected')
    const pausedAt = new Date()
    const who = { userId: USER, sessionId: await open({}, { pausedAt, pauseRevision: 1 }) }
    const doc = (await bergaRequests().findOne({ 'steps.sessionId': who.sessionId }))!

    await heldAgain(who, 'pay_invoice', { invoice: '1' })
    await Bun.sleep(2)
    expect(await reserveResume(doc, pausedAt, 1)).toBe(true)
    await Bun.sleep(2)
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
  })

  test('a paused turn the person lets go on holds them too, and one still paused does not', async () => {
    answers('rejected')
    for (const status of ['resuming', 'resumed', 'paused'] as const) {
      const who = { userId: USER, sessionId: await open() }

      await heldAgain(who, 'pay_invoice', { invoice: '1' })
      await Bun.sleep(2)
      await turnPauses().insertOne({
        _id: crypto.randomUUID(),
        sessionId: who.sessionId,
        ownerUserId: USER,
        teamId: TEAM,
        turnKey: 'turn',
        status,
        pausedAt: new Date(),
        ...(status === 'paused' ? {} : { settledAt: new Date() }),
      } as never)
      await Bun.sleep(2)
      const held = await heldAgain(who, 'pay_invoice', { invoice: '1' })

      if (status === 'paused') expect(held).toBeUndefined()
      else expect(held).toContain('Not done')
    }
  })

  test('what went out while the turn was paused counts too, from the Task or its thread', async () => {
    answers('rejected')
    for (const fromThread of [false, true]) {
      const sessionId = await open()
      const thread = crypto.randomUUID()
      const pausedAt = new Date()

      await agentConversations().insertOne({
        sessionId: thread,
        userId: USER,
        teamId: TEAM,
        parentSessionId: sessionId,
      } as never)
      const pause = await openTurnPause({
        teamId: TEAM,
        sessionId,
        ownerUserId: USER,
        turnKey: 'turn',
        streamId: 'stream',
        code: 'repeat',
        count: 12,
        tool: null,
        summary: { steps: 12, failed: 0, tools: [] },
        pausedAt,
        expiresAt: new Date(pausedAt.getTime() + 60_000),
      })

      await Bun.sleep(2)
      const first = { userId: USER, sessionId: fromThread ? thread : sessionId }

      expect(await heldAgain(first, 'pay_invoice', { invoice: '1' })).toBeUndefined()
      await Bun.sleep(2)
      await finishTurnPause((await settleTurnPause(pause!._id, 'resuming', { via: 'button' }))!)
      await Bun.sleep(2)
      expect(
        await heldAgain({ userId: USER, sessionId }, 'pay_invoice', { invoice: '1' }),
      ).toContain('Not done')
    }
  })

  /** The Task and the threads under it, each opened by the one before. */
  const family = async (threads: number) => {
    const line = [await open()]

    for (let index = 0; index < threads; index++) {
      const sessionId = crypto.randomUUID()

      await agentConversations().insertOne({
        sessionId,
        userId: USER,
        teamId: TEAM,
        parentSessionId: line.at(-1),
      } as never)
      line.push(sessionId)
    }

    return line.map((sessionId) => ({ userId: USER, sessionId }))
  }
  const pauseOf = async (sessionId: string, ttlMs = 60_000) => {
    const pausedAt = new Date()
    const pause = await openTurnPause({
      teamId: TEAM,
      sessionId,
      ownerUserId: USER,
      turnKey: 'turn',
      streamId: 'stream',
      code: 'repeat',
      count: 12,
      tool: null,
      summary: { steps: 12, failed: 0, tools: [] },
      pausedAt,
      expiresAt: new Date(pausedAt.getTime() + ttlMs),
    })

    await Bun.sleep(2)

    return pause!
  }
  const pauseAndGoOn = async (sessionId: string) => {
    const pause = await pauseOf(sessionId)

    await finishTurnPause((await settleTurnPause(pause._id, 'resuming', { via: 'button' }))!)
    await Bun.sleep(2)
  }

  test('a stop counts wherever it was: in the thread that paid, or between it and the Task', async () => {
    answers('rejected')
    // Who pays, whose turn is paused and goes on, and who pays again: 0 is the Task.
    for (const [pays, stops, again] of [
      [1, 1, 0],
      [2, 1, 2],
      [2, 1, 0],
      [2, 2, 1],
    ] as const) {
      const line = await family(2)

      expect(await heldAgain(line[pays]!, 'pay_invoice', { invoice: '1' })).toBeUndefined()
      await Bun.sleep(2)
      await pauseAndGoOn(line[stops]!.sessionId)
      expect(await heldAgain(line[again]!, 'pay_invoice', { invoice: '1' })).toContain('Not done')
    }
    expect(lines).toHaveLength(4)
  })

  test('a thread whose turn was cut short after paying holds the Task too', async () => {
    answers('rejected')
    for (const end of ['error', 'timeout', 'cancelled'] as const) {
      const [task, thread, other] = await family(2)
      const cut = async (sessionId: string) => {
        noteBergaRunEnd({ userId: USER, teamId: TEAM, sessionId }, end)
        await Bun.sleep(50)
      }

      await cut(thread!.sessionId)
      await heldAgain(thread!, 'pay_invoice', { invoice: '1' })
      await cut(other!.sessionId)
      // Neither a cut before it paid, nor one in a thread that had no part in it.
      expect(await heldAgain(task!, 'pay_invoice', { invoice: '1' })).toBeUndefined()
      await heldAgain(thread!, 'pay_invoice', { invoice: '2' })
      await cut(thread!.sessionId)
      for (const who of [task!, other!])
        expect(await heldAgain(who, 'pay_invoice', { invoice: '2' })).toContain('Not done')
    }
    expect(lines).toHaveLength(3)
  })

  test('one whose computer was lost holds the Task, until a turn of it ends by itself', async () => {
    answers('rejected')
    const [task, thread] = await family(1)
    const chat = { sessionId: thread!.sessionId }

    for (const args of [{ invoice: '1' }, { to: 'ana@acme.test' }]) {
      const tool = 'invoice' in args ? 'pay_invoice' : 'send_email'

      await agentConversations().updateOne(chat, {
        $set: { 'claudeCodePreviewContext.handedOffTurnKey': 'lost' },
      })
      await heldAgain(thread!, tool, args)
      expect(await heldAgain(thread!, tool, { ...args, note: 'b' })).toBeUndefined()
      expect(await heldAgain(task!, tool, args)).toContain('Not done')
    }
    await heldAgain(thread!, 'publish_post', { title: 'a' })
    await Bun.sleep(2)
    await agentConversations().updateOne(chat, {
      $set: {
        mexericaLastTurn: { startedAt: new Date(), at: new Date(), ended: 'normal', models: null },
      },
    })
    expect(await heldAgain(task!, 'publish_post', { title: 'a' })).toBeUndefined()
    expect(lines).toHaveLength(2)
  })

  test('so does one still waiting in a pause, but not its own late call', async () => {
    answers('rejected')
    const [task, thread] = await family(1)

    await pauseOf(thread!.sessionId)
    for (const invoice of ['1', '2'])
      expect(await heldAgain(thread!, 'pay_invoice', { invoice })).toBeUndefined()
    for (let call = 0; call < 2; call++)
      expect(await heldAgain(task!, 'pay_invoice', { invoice: '1' })).toContain('Not done')
    expect(lines).toHaveLength(1)
  })

  test('the reminder a silent thread gets counts like one to the Task', async () => {
    answers('rejected')
    const [task, thread] = await family(1)

    await heldAgain(thread!, 'pay_invoice', { invoice: '1' })
    await Bun.sleep(2)
    await agentMessages().insertOne({
      sessionId: thread!.sessionId,
      userId: USER,
      index: 1,
      role: 'user',
      messageId: threadReminderId(thread!.sessionId, 'delegation'),
      parts: [],
      createdAt: new Date(),
    } as never)
    await Bun.sleep(2)
    for (const who of [thread!, task!])
      expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
  })

  test('a stop in a thread that had no part in it asks nothing', async () => {
    answers('rejected')
    const [task, thread] = await family(1)

    await heldAgain(task!, 'pay_invoice', { invoice: '1' })
    await Bun.sleep(2)
    await pauseAndGoOn(thread!.sessionId)
    expect(await heldAgain(task!, 'pay_invoice', { invoice: '1' })).toBeUndefined()
    expect(lines).toEqual([])
  })

  test('a pause that ran out counts once it has, though nobody answered it', async () => {
    answers('rejected')
    for (const ttlMs of [60_000, 1]) {
      const who = { userId: USER, sessionId: await open() }

      await heldAgain(who, 'pay_invoice', { invoice: '1' })
      await Bun.sleep(2)
      const { _id } = await pauseOf(who.sessionId, ttlMs)

      await Bun.sleep(5)
      const held = await heldAgain(who, 'pay_invoice', { invoice: '1' })

      expect((await turnPauses().findOne({ _id }))?.status).toBe('paused')
      if (ttlMs === 1) expect(held).toContain('Not done')
      else expect(held).toBeUndefined()
    }
  })

  test('going on after a usage limit cut the turn holds them too', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }

    await heldAgain(who, 'pay_invoice', { invoice: '1' })
    await Bun.sleep(2)
    await agentMessages().insertOne({
      sessionId: who.sessionId,
      userId: USER,
      index: 1,
      role: 'user',
      messageId: 'first-after-limit-1',
      parts: [],
      createdAt: new Date(),
    } as never)
    await Bun.sleep(2)
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
  })

  test('a payment is remembered however much is made after it', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }

    await heldAgain(who, 'pay_invoice', { invoice: '1' })
    for (let row = 0; row < 205; row++) await heldAgain(who, 'create_row', { row })
    expect((await stepOf(who.sessionId)).sent!.length).toBeLessThanOrEqual(201)
    await stall(who.sessionId)
    expect(await heldAgain(who, 'pay_invoice', { invoice: '1' })).toContain('Not done')
    expect(await heldAgain(who, 'create_row', { row: 204 })).toContain('Not done')
  })

  test('the card hides secrets and stays short', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }
    const args = {
      items: Array.from({ length: 5000 }, (_, index) => `line ${String(index)}`),
      notes: Array.from({ length: 20 }, (_, index) => [`note_${String(index)}`, 'x'.repeat(300)]),
      amount: 10,
      to: 'ana@acme.test',
      credit_card: { number: '5111' },
      link: 'https://acme.test/pay?token=DDDDDDDDDDDD',
      body: '{"password": "EEEEEEEE"}',
      api_key: 'AAA',
      authorization: 'Bearer BBB',
      cvv: '987',
      card: { number: '4111111111111111' },
    }

    await heldAgain(who, 'pay_invoice', args)
    await stall(who.sessionId)
    await heldAgain(who, 'pay_invoice', args)
    expect(lines[0]).not.toMatch(/AAA|BBB|987|4111|5111|DDDD|EEEE/u)
    expect(lines[0]).toContain('"amount":10')
    expect(lines[0]).toContain('ana@acme.test')
    expect(lines[0]).toContain('"+4997"')
    expect(lines[0]!.length).toBeLessThan(1200)
  })

  test('an amount inside another field is in sight too', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }
    const notes = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`note_${String(index)}`, 'x'.repeat(300)]),
    )
    const args = { payment: { notes, amount: 10, to: 'ana@acme.test' } }

    await heldAgain(who, 'pay_invoice', args)
    await stall(who.sessionId)
    lines.length = 0
    await heldAgain(who, 'pay_invoice', args)
    expect(lines[0]).toContain('"amount":10')
    expect(lines[0]).toContain('ana@acme.test')
  })

  test('a service called without arguments is held as well', async () => {
    answers('rejected')
    const who = { userId: USER, sessionId: await open() }
    const body = new TextEncoder().encode(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'publish_now' },
      }),
    )

    expect(await mcpHeldAgain(body, who)).toBeUndefined()
    await stall(who.sessionId)
    expect(await mcpHeldAgain(body, who)).toContain('Not done')
  })

  test('a thread the Task opened counts as the Task', async () => {
    answers('rejected')
    const task = await open()
    const now = new Date()
    const child = crypto.randomUUID()

    await agentConversations().insertOne({
      sessionId: child,
      userId: USER,
      teamId: TEAM,
      parentSessionId: task,
      title: 'Child',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    })
    await heldAgain({ userId: USER, sessionId: child }, 'pay_invoice', { invoice: '1' })
    await stall(task)
    expect(
      await heldAgain({ userId: USER, sessionId: task }, 'pay_invoice', { invoice: '1' }),
    ).toContain('Not done')
  })

  test('other conversations and closed steps are left alone, and nothing is written for them', async () => {
    answers('rejected')
    const args = { to: 'ana@acme.test' }
    const closed = {
      userId: USER,
      sessionId: await open({ status: 'done', retriedAt: new Date() }),
    }

    expect(await heldAgain({ userId: USER, sessionId: 'chat' }, 'send_email', args)).toBeUndefined()
    expect(await heldAgain(closed, 'send_email', args)).toBeUndefined()
    expect((await stepOf(closed.sessionId)).sent).toBeUndefined()
  })

  test('the Task is told what left it, and neither text nor address is stored', async () => {
    const who = { userId: USER, sessionId: await open() }

    expect(retryBrief(await stepOf(who.sessionId))).not.toContain('wrote down')
    await heldAgain(who, 'send_email', { to: 'ana@acme.test', body: 'Friday.' })
    const step = await stepOf(who.sessionId)

    expect(JSON.stringify(step.sent)).not.toMatch(/ana@acme|Friday/u)
    expect(retryBrief(step)).toContain('"send_email"')
    expect(attemptBrief(step, { number: 2, max: 3, failed: [] })).toContain('"send_email"')
  })
})
