import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import * as turns from '@/lib/agent/conversation-turn'
import * as threads from '@/lib/agent/thread-bridge'
import { resolveMeetingToolModule } from '@/lib/claude-code-preview/preview-tools/meetings'
import { AppError } from '@/lib/errors'
import * as identity from '@/lib/identity'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { meetingRecallAccountRoutes } from '@/routes/meeting-recall-account'
import { meetingsRoutes } from '@/routes/meetings'

import { createPendingMeetingBot, findMeetingBotByBotId } from './bot-store'
import {
  assertRecallRegion,
  findTeamRecallByok,
  publicRecallByokView,
  upsertTeamRecallByok,
} from './byok-store'
import { joinMeeting } from './meetings'
import * as recall from './recall'
import { generateBotWebhookToken, verifyByokRecallWebhook } from './webhook-auth'

import type * as dbActual from '@/lib/db'
import type { TeamAuthVariables } from '@/middleware/auth'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const created = spyOn(recall, 'createMeetingBot')
const tested = spyOn(recall, 'testRecallCredentials')
const left = spyOn(recall, 'leaveMeeting')
const status = spyOn(recall, 'meetingBotStatus')
const thread = spyOn(threads, 'createAgentThread')
const turn = spyOn(turns, 'startConversationTurn')
const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'member' } as never)

const realRecall = config.meetings.recall
const newJoinsPaused = config.meetings.newJoinsPaused

afterEach(() => {
  config.meetings.newJoinsPaused = newJoinsPaused
})
const realLinodeKey = config.byos.linode.encryptionKeyId
const realLinodeEnv = process.env.LINODE_BYOK_ENCRYPTION_KEY

function mountAccountApp(opts: { role: string; isAgentRun?: boolean }) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError)
      return c.json({ error: { code: err.code, message: err.message } }, err.status)

    return c.json({ error: { code: 'internal', message: String(err) } }, 500)
  })
  app.use('*', async (c, next) => {
    c.set('userId', 'user-admin')
    c.set('teamId', 'team-byok')
    c.set('teamRole', opts.role as TeamAuthVariables['teamRole'])
    c.set('sessionId', 'sess-human')
    if (opts.isAgentRun) c.set('agentRun', { runId: 'run-1' } as never)
    await next()
  })
  app.route('/', meetingRecallAccountRoutes)

  return app
}

function mountWebhookApp() {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof AppError)
      return c.json({ error: { code: err.code, message: err.message } }, err.status)

    return c.json({ error: { code: 'internal', message: String(err) } }, 500)
  })
  app.route('/meetings', meetingsRoutes)

  return app
}

beforeEach(() => {
  memory = portabilityDb()
  for (const spy of [created, tested, left, status, thread, turn]) spy.mockReset()
  process.env.LINODE_BYOK_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
  config.meetings.recall = {
    apiKey: 'global-ours-key',
    region: 'us-west-2',
    webhookSecret: 'whsec_dGVzdHNlY3JldA==',
    sttProvider: 'deepgram',
    deepgramModel: 'nova-3',
    sttLanguage: 'multi',
    useSeparateStreams: false,
    allowedTeams: ['team-allowed-only'],
    botsPerTeamPerDay: 10,
    maxConcurrentBotsPerTeam: 1,
    waitingRoomTimeoutSeconds: 300,
    nooneJoinedTimeoutSeconds: 300,
    maxDurationSeconds: 7_200,
  }
  tested.mockResolvedValue({ ok: true })
  created.mockResolvedValue('byok-bot-1')
  left.mockResolvedValue()
  status.mockResolvedValue({ joined: true, last: { code: 'in_call_recording', sub_code: null } })
  turn.mockResolvedValue({ status: 'started', run: Promise.resolve(undefined) })
  thread.mockImplementation((from, _prompt, title) => {
    memory.rows('agent_conversations').push({
      _id: 'task-byok',
      sessionId: 'task-byok',
      userId: from.userId,
      teamId: from.teamId,
      title,
      parentSessionId: from.sessionId,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })

    return Promise.resolve({
      threadId: 'task-byok',
      _links: { web: '/teams/team-byok/agent/task-byok' },
    } as never)
  })
  memory.rows('agent_conversations').push({
    _id: 'bot-parent',
    sessionId: 'bot-parent',
    userId: 'user-admin',
    teamId: 'team-byok',
    title: 'Ada',
    avatar: '07-ada',
  })
})

afterAll(() => {
  config.meetings.recall = realRecall
  config.byos.linode.encryptionKeyId = realLinodeKey
  if (realLinodeEnv === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  else process.env.LINODE_BYOK_ENCRYPTION_KEY = realLinodeEnv
  for (const spy of [created, tested, left, status, thread, turn, member]) spy.mockRestore()
})

describe('BYOK Recall.ai storage, SSRF protection & routes (MEP-831)', () => {
  test('rejects arbitrary regions to prevent SSRF', async () => {
    expect(() => assertRecallRegion('evil.attacker.com#')).toThrow(
      'Recall.ai region must be one of',
    )
    expect(() => assertRecallRegion('us-west-1')).toThrow('Recall.ai region must be one of')

    const app = mountAccountApp({ role: 'ADMINISTRATOR' })
    const res = await app.request('/', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'recall_test_1234', region: 'evil.example.com' }),
    })

    expect(res.status).toBe(400)
  })

  test('seals apiKey, exposes only last4 to admins, and blocks non-admins and agent runs', async () => {
    const adminApp = mountAccountApp({ role: 'ADMINISTRATOR' })
    const putRes = await adminApp.request('/', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'recall_live_secret_9876', region: 'eu-central-1' }),
    })

    expect(putRes.status).toBe(200)
    const body = (await putRes.json()) as Record<string, unknown>

    expect(body.configured).toBe(true)
    expect(body.region).toBe('eu-central-1')
    expect(body.last4).toBe('9876')
    expect(JSON.stringify(body)).not.toContain('recall_live_secret_9876')
    expect(tested).toHaveBeenCalledWith({
      apiKey: 'recall_live_secret_9876',
      region: 'eu-central-1',
    })

    // Non-admin cannot mutate and does not see last4.
    const memberApp = mountAccountApp({ role: 'MEMBER' })
    const getMember = await memberApp.request('/')
    const memberBody = (await getMember.json()) as Record<string, unknown>

    expect(memberBody.configured).toBe(true)
    expect(memberBody.last4).toBeNull()
    const deniedMember = await memberApp.request('/', { method: 'DELETE' })

    expect(deniedMember.status).toBe(403)

    // Bot / agentRun blocked by requireKeyOwner even if teamRole is ADMINISTRATOR.
    const botApp = mountAccountApp({ role: 'ADMINISTRATOR', isAgentRun: true })
    const deniedBot = await botApp.request('/test', { method: 'POST' })

    expect(deniedBot.status).toBe(403)

    // Admin human can delete.
    const delRes = await adminApp.request('/', { method: 'DELETE' })

    expect(delRes.status).toBe(204)
    expect(await findTeamRecallByok('team-byok')).toBeNull()
  })
})

describe('BYOK precedence, zero silent fallback, and per-bot webhook isolation (MEP-831)', () => {
  test('maintenance rejects new managed and team-owned joins without withdrawing leave tools', async () => {
    await upsertTeamRecallByok({
      teamId: 'team-byok',
      userId: 'user-admin',
      apiKey: 'fixture-team-key',
      region: 'eu-central-1',
    })
    config.meetings.recall!.allowedTeams = ['team-managed']
    config.meetings.newJoinsPaused = true
    for (const teamId of ['team-managed', 'team-byok']) {
      const mod = await resolveMeetingToolModule({ teamId })
      const names = (mod.definitions as { name: string }[]).map(({ name }) => name)

      expect(names).not.toContain('meeting_join')
      expect(names).toContain('meeting_leave')
      for (const url of ['https://meet.google.com/abc-defg-hij', 'https://zoom.us/j/12345678901']) {
        for (const voiceMode of [false, true]) {
          await expect(
            joinMeeting(
              { userId: 'user-admin', teamId, sessionId: 'bot-parent', locale: 'pt-BR' },
              url,
              undefined,
              { voiceMode },
            ),
          ).rejects.toMatchObject({ status: 503, code: 'meeting_new_joins_paused' })
        }
      }
    }
    expect(created).not.toHaveBeenCalled()
    expect(memory.rows('mexerica_meeting_bots')).toEqual([])
  })

  test('uses workspace BYOK even when team is not in RECALL_ALLOWED_TEAMS and enables meeting tools', async () => {
    const binding = await upsertTeamRecallByok({
      teamId: 'team-byok',
      userId: 'user-admin',
      apiKey: 'recall_own_key_4321',
      region: 'eu-central-1',
    })

    // Global allowlist denies team-byok, yet BYOK unlocks meeting tools.
    const mod = await resolveMeetingToolModule({ teamId: 'team-byok' })

    expect((mod.definitions as { name: string }[]).map((d) => d.name)).toContain('meeting_join')

    await joinMeeting(
      { userId: 'user-admin', teamId: 'team-byok', sessionId: 'bot-parent', locale: 'pt-BR' },
      'https://meet.google.com/abc-defg-hij',
    )

    expect(created).toHaveBeenCalledTimes(1)
    const [createInput, creds] = created.mock.calls[0]!

    expect(creds).toEqual({ apiKey: 'recall_own_key_4321', region: 'eu-central-1' })
    expect(createInput.webhookUrl).toContain(`bindingId=${encodeURIComponent(binding._id)}`)
    expect(createInput.webhookUrl).toContain('botToken=')

    const botRecord = await findMeetingBotByBotId('byok-bot-1')

    expect(botRecord?.accountKind).toBe('own')
    expect(botRecord?.bindingId).toBe(binding._id)
    expect(botRecord?.webhookTokenHash).toBeTruthy()
  })

  test('marks keyRejectedAt on 401/402 and NEVER falls back silently to global server account', async () => {
    await upsertTeamRecallByok({
      teamId: 'team-byok',
      userId: 'user-admin',
      apiKey: 'recall_bad_key_0000',
      region: 'us-east-1',
    })
    // Allow team-byok in global allowlist to prove we still NEVER fall back to 'ours'.
    config.meetings.recall!.allowedTeams = ['team-byok']
    created.mockRejectedValueOnce(
      new AppError(502, 'recall_error', 'Recall.ai /bot/ failed: unauthorized', {
        recallStatus: 401,
      }),
    )

    await expect(
      joinMeeting(
        { userId: 'user-admin', teamId: 'team-byok', sessionId: 'bot-parent', locale: 'en' },
        'https://meet.google.com/xyz-1234-abc',
      ),
    ).rejects.toThrow('API key was rejected')

    // Recall was called ONLY ONCE (with BYOK creds), never retried with 'ours'!
    expect(created).toHaveBeenCalledTimes(1)
    expect(created.mock.calls[0]![1]).toEqual({
      apiKey: 'recall_bad_key_0000',
      region: 'us-east-1',
    })

    const updated = await findTeamRecallByok('team-byok')

    expect(updated?.keyRejectedAt).toBeInstanceOf(Date)
    expect(publicRecallByokView(updated, true)).toMatchObject({
      configured: true,
      last4: '0000',
    })
  })

  test('forged webhook from binding A cannot reach botId of binding B or an ours bot', async () => {
    config.meetings.newJoinsPaused = true
    const tokenA = generateBotWebhookToken()
    const tokenB = generateBotWebhookToken()

    const botA = await createPendingMeetingBot({
      teamId: 'team-a',
      userId: 'u-a',
      parentBotSessionId: 'p-a',
      botName: 'Ada',
      meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc',
      platform: 'google_meet',
      accountKind: 'own',
      bindingId: 'binding-a',
      region: 'us-west-2',
      capSeconds: 7200,
      webhookTokenHash: tokenA.tokenHash,
    })
    const botB = await createPendingMeetingBot({
      teamId: 'team-b',
      userId: 'u-b',
      parentBotSessionId: 'p-b',
      botName: 'Berga',
      meetingUrl: 'https://meet.google.com/ddd-eeee-fff',
      platform: 'google_meet',
      accountKind: 'own',
      bindingId: 'binding-b',
      region: 'eu-central-1',
      capSeconds: 7200,
      webhookTokenHash: tokenB.tokenHash,
    })

    // Attach botIds in memory DB.
    const rows = memory.rows('mexerica_meeting_bots') as { _id: string; botId?: string }[]

    rows.find((r) => r._id === botA._id)!.botId = 'recall-bot-a'
    rows.find((r) => r._id === botB._id)!.botId = 'recall-bot-b'

    // Legitimate delivery for bot A succeeds.
    expect(
      await verifyByokRecallWebhook({
        botId: 'recall-bot-a',
        bindingId: 'binding-a',
        botToken: tokenA.token,
      }),
    ).toBe(true)

    // Cross-workspace forgery: binding A's token trying to deliver to bot B MUST fail.
    expect(
      await verifyByokRecallWebhook({
        botId: 'recall-bot-b',
        bindingId: 'binding-a',
        botToken: tokenA.token,
      }),
    ).toBe(false)

    // Route-level check: forged request gets HTTP 401; valid request gets HTTP 200.
    const app = mountWebhookApp()
    const forgedPayload = JSON.stringify({
      event: 'transcript.data',
      data: { bot: { id: 'recall-bot-b' }, data: { words: [{ text: 'hello' }] } },
    })
    const forgedRes = await app.request(
      `/meetings/recall/webhook?bindingId=binding-a&botToken=${encodeURIComponent(tokenA.token)}`,
      { method: 'POST', body: forgedPayload },
    )

    expect(forgedRes.status).toBe(401)

    const validPayload = JSON.stringify({
      event: 'transcript.data',
      data: { bot: { id: 'recall-bot-a' }, data: { words: [{ text: 'hello' }] } },
    })
    const validRes = await app.request(
      `/meetings/recall/webhook?bindingId=binding-a&botToken=${encodeURIComponent(tokenA.token)}`,
      { method: 'POST', body: validPayload },
    )

    expect(validRes.status).toBe(200)
  })
})
