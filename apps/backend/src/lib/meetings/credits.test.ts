import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { toolCreditsRoutes } from '@/routes/tool-credits'

import {
  attachCreatedMeetingBot,
  createPendingMeetingBot,
  findMeetingBotByBotId,
} from './bot-store'
import {
  checkMeetingCreditsBeforeJoin,
  hasRemainingMeetingCredits,
  settleMeetingBotCredits,
} from './credits'
import * as recall from './recall'
import { finalizeMeetingBot, reconcileMeetingBots } from './reconciler'

import type * as dbActual from '@/lib/db'
import type { TeamAuthVariables } from '@/middleware/auth'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const realFetch = globalThis.fetch
const realBox = { ...config.box }
const realMeetings = { ...config.meetings }

const leftSpy = spyOn(recall, 'leaveMeeting')
const detailsSpy = spyOn(recall, 'meetingBotDetails')

function mountToolCreditsApp(opts: { role: string; isAgentRun?: boolean }) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.code, message: error.message }, error.status as 400)
    }

    return c.json({ error: 'internal' }, 500)
  })
  app.use('*', async (c, next) => {
    c.set('userId', 'user-1')
    c.set('teamId', 'team-1')
    c.set('teamRole', opts.role as TeamAuthVariables['teamRole'])
    if (opts.isAgentRun) c.set('agentRun', { runId: 'run-1' } as never)
    else c.set('sessionId', 'sess-1')
    await next()
  })
  app.route('/', toolCreditsRoutes)

  return app
}

beforeEach(() => {
  memory = portabilityDb()
  leftSpy.mockReset()
  leftSpy.mockResolvedValue(undefined)
  detailsSpy.mockReset()
  detailsSpy.mockResolvedValue({
    joined: true,
    last: { code: 'in_call_recording', sub_code: null },
    changes: [{ code: 'joining_call', created_at: '2026-12-16T00:00:00.000Z' }],
  })
  config.box.billingUrl = 'https://billing.example.test'
  config.box.billingServiceToken = 'svc-token-test'
  config.meetings.recall = {
    apiKey: 'recall-key',
    region: 'us-west-2',
    webhookSecret: 'whsec_test',
    sttProvider: 'deepgram',
    deepgramModel: 'nova-3',
    sttLanguage: 'multi',
    useSeparateStreams: false,
    allowedTeams: ['team-1'],
    botsPerTeamPerDay: 20,
    maxConcurrentBotsPerTeam: 1,
    waitingRoomTimeoutSeconds: 300,
    nooneJoinedTimeoutSeconds: 300,
    maxDurationSeconds: 7_200,
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
  config.box.billingUrl = realBox.billingUrl
  config.box.billingServiceToken = realBox.billingServiceToken
  config.meetings.recall = realMeetings.recall
})

afterAll(() => {
  leftSpy.mockRestore()
  detailsSpy.mockRestore()
})

describe('MEP-834: workspace tool-credits wallet over MEXERICA_BILLING_URL', () => {
  test('self-host without MEXERICA_BILLING_URL is a clean no-op with zero billing calls', async () => {
    config.box.billingUrl = undefined
    let fetched = false

    globalThis.fetch = (() => {
      fetched = true

      return Promise.resolve(new Response('{}'))
    }) as unknown as typeof fetch

    const preCheck = await checkMeetingCreditsBeforeJoin({
      teamId: 'team-1',
      userId: 'user-1',
      maxDurationSeconds: 7_200,
    })

    expect(preCheck).toEqual({ enforced: false, capSeconds: 7_200 })
    expect(await hasRemainingMeetingCredits('team-1')).toBe(true)

    const app = mountToolCreditsApp({ role: 'ADMINISTRATOR' })
    const getRes = await app.request('http://local/')

    expect(getRes.status).toBe(200)
    expect(await getRes.json()).toMatchObject({ enabled: false, hasRecallByok: false })

    const postRes = await app.request('http://local/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(postRes.status).toBe(404)
    expect(fetched).toBe(false)
  })

  test('pre-check returns 402 insufficient_tool_credits and clamps capSeconds from balance', async () => {
    const check402 = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ allowed: false }), { status: 402 }),
      )) as unknown as typeof fetch

    await expect(
      checkMeetingCreditsBeforeJoin({
        teamId: 'team-1',
        userId: 'user-1',
        maxDurationSeconds: 7_200,
        upstream: check402,
      }),
    ).rejects.toMatchObject({ status: 402, code: 'insufficient_tool_credits' })

    const checkClamped = (() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ allowed: true, maxDurationSeconds: 1_800, balanceCredits: 300 }),
          { status: 200 },
        ),
      )) as unknown as typeof fetch

    const result = await checkMeetingCreditsBeforeJoin({
      teamId: 'team-1',
      userId: 'user-1',
      maxDurationSeconds: 7_200,
      upstream: checkClamped,
    })

    expect(result).toEqual({ enforced: true, capSeconds: 1_800, balanceCredits: 300 })
  })

  test('settles waiting-room + call duration idempotently and reconciler retries pending settlements', async () => {
    const startedAt = new Date('2026-12-16T01:00:00.000Z')
    const endedAt = new Date('2026-12-16T01:12:30.000Z')
    const pending = await createPendingMeetingBot({
      teamId: 'team-1',
      userId: 'user-1',
      parentBotSessionId: 'parent-1',
      botName: 'Mexerica',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      platform: 'google_meet',
      accountKind: 'ours',
      bindingId: null,
      region: 'us-west-2',
      capSeconds: 7_200,
      createdAt: startedAt,
    })

    await attachCreatedMeetingBot(pending._id, 'bot-settle-1')
    await memory
      .collection('mexerica_meeting_bots')
      .updateOne({ _id: pending._id }, { $set: { ttsChars: 140, ttsCalls: 2 } })

    let attempts = 0
    let settledPayload: Record<string, unknown> | null = null
    let idempotencyHeader = ''

    globalThis.fetch = ((url: string, init: RequestInit) => {
      const path = new URL(url).pathname

      if (path.endsWith('/tool-credits/settle')) {
        attempts += 1
        settledPayload = JSON.parse(init.body as string) as Record<string, unknown>
        idempotencyHeader = (init.headers as Record<string, string>)['Idempotency-Key'] ?? ''
        if (attempts === 1) return Promise.resolve(new Response('temporary', { status: 503 }))

        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      }

      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as unknown as typeof fetch

    await finalizeMeetingBot('bot-settle-1', {
      endedAt,
      code: 'call_ended',
      changes: [
        { code: 'joining_call', created_at: '2026-12-16T01:00:00.000Z' },
        { code: 'in_waiting_room', created_at: '2026-12-16T01:00:05.000Z' },
        { code: 'in_call_recording', created_at: '2026-12-16T01:02:00.000Z' },
        { code: 'call_ended', created_at: '2026-12-16T01:12:30.000Z' },
      ],
    })

    const afterFirst = await findMeetingBotByBotId('bot-settle-1')

    expect(afterFirst?.settlementStatus).toBe('pending')
    expect(afterFirst?.billableSeconds).toBe(750)
    expect(idempotencyHeader).toBe('meeting-bot:bot-settle-1')
    expect(settledPayload).toMatchObject({
      feature: 'meetings',
      botId: 'bot-settle-1',
      billableSeconds: 750,
      includesWaitingRoom: true,
      ttsChars: 140,
      ttsCalls: 2,
    })

    const rec = await reconcileMeetingBots(60_000)

    expect(rec.settled).toBe(1)
    const afterRetry = await findMeetingBotByBotId('bot-settle-1')

    expect(afterRetry?.settlementStatus).toBe('settled')
    // Second call is an idempotent no-op.
    expect(await settleMeetingBotCredits(afterRetry!)).toBe('settled')
    expect(attempts).toBe(2)
  })

  test('reconciler automatically leaves live managed bot when tool credits run out', async () => {
    const pending = await createPendingMeetingBot({
      teamId: 'team-1',
      userId: 'user-1',
      parentBotSessionId: 'parent-1',
      botName: 'Mexerica',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      platform: 'google_meet',
      accountKind: 'ours',
      bindingId: null,
      region: 'us-west-2',
      capSeconds: 7_200,
    })

    await attachCreatedMeetingBot(pending._id, 'bot-depleted-1')
    await memory
      .collection('mexerica_meeting_bots')
      .updateOne({ _id: pending._id }, { $set: { sessionId: 'task-1' } })

    globalThis.fetch = ((url: string) => {
      const path = new URL(url).pathname

      if (path.endsWith('/tool-credits/balance')) {
        return Promise.resolve(
          new Response(JSON.stringify({ depleted: true, balanceCredits: 0 }), { status: 200 }),
        )
      }

      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }) as unknown as typeof fetch

    const rec = await reconcileMeetingBots(60_000)

    expect(rec.ended).toBe(1)
    expect(leftSpy).toHaveBeenCalledWith('bot-depleted-1')
    const bot = await findMeetingBotByBotId('bot-depleted-1')

    expect(bot?.status).toBe('ended')
    expect(bot?.lastStatusSubCode).toBe('tool_credits_exhausted')
  })

  test('routes return wallet balance + usage breakdown for any workspace and guard checkout to human admins', async () => {
    await memory.collection('mexerica_usage_events').insertOne({
      _id: 'ev-1',
      at: new Date(),
      service: 'meetings',
      provider: 'recall',
      teamId: 'team-1',
      keySource: 'ours',
      units: { seconds: 600 },
      status: 'ok',
    })

    globalThis.fetch = ((url: string) => {
      const path = new URL(url).pathname

      if (path.endsWith('/tool-credits')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              balanceCredits: 1200,
              balanceLabel: '1,200 credits',
              currency: 'USD',
            }),
            { status: 200 },
          ),
        )
      }
      if (path.endsWith('/tool-credits/checkout')) {
        return Promise.resolve(
          new Response(JSON.stringify({ url: 'https://checkout.example.test/pack' }), {
            status: 200,
          }),
        )
      }

      return Promise.resolve(new Response('{}', { status: 404 }))
    }) as unknown as typeof fetch

    const memberApp = mountToolCreditsApp({ role: 'MEMBER' })
    const getRes = await memberApp.request('http://local/')

    expect(getRes.status).toBe(200)
    expect(await getRes.json()).toMatchObject({
      enabled: true,
      balanceCredits: 1200,
      balanceLabel: '1,200 credits',
      hasRecallByok: false,
      usageByTool: [{ service: 'meetings', requests: 1, seconds: 600, characters: 0 }],
    })

    const memberCheckout = await memberApp.request('http://local/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(memberCheckout.status).toBe(403)

    const agentAdminApp = mountToolCreditsApp({ role: 'ADMINISTRATOR', isAgentRun: true })
    const agentCheckout = await agentAdminApp.request('http://local/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(agentCheckout.status).toBe(403)

    const adminApp = mountToolCreditsApp({ role: 'ADMINISTRATOR' })
    const adminCheckout = await adminApp.request('http://local/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packId: 'pack_small' }),
    })

    expect(adminCheckout.status).toBe(200)
    expect(await adminCheckout.json()).toEqual({ url: 'https://checkout.example.test/pack' })
  })
})
