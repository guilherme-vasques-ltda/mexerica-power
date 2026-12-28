import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as turns from '@/lib/agent/conversation-turn'
import { agentConversations } from '@/lib/agent/db/shared'
import * as threads from '@/lib/agent/thread-bridge'
import * as identity from '@/lib/identity'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import * as meteringSources from '@/mexerica/metering/sources'

import {
  computeBillableSeconds,
  createPendingMeetingBot,
  extractRecallTimeline,
  meetingBots,
  registerOwnMeetingCredentialsResolver,
  resolveMeetingBotCredentials,
} from './bot-store'
import { leaveMeetingByBotId } from './leave'
import { chatInMeeting, handleRecallEvent, joinMeeting } from './meetings'
import * as recall from './recall'
import { finalizeMeetingBot, ORPHAN_GRACE_MS, reconcileMeetingBots } from './reconciler'

import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const created = spyOn(recall, 'createMeetingBot')
const left = spyOn(recall, 'leaveMeeting')
const typed = spyOn(recall, 'sendMeetingChat')
const status = spyOn(recall, 'meetingBotStatus')
const details = spyOn(recall, 'meetingBotDetails')
const configured = spyOn(recall, 'recallConfig')
const thread = spyOn(threads, 'createAgentThread')
const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'member' } as never)
const turn = spyOn(turns, 'startConversationTurn')
const metered = spyOn(meteringSources, 'meterMeetingBot')

const realRecall = config.meetings.recall
const newJoinsPaused = config.meetings.newJoinsPaused

afterEach(() => {
  config.meetings.newJoinsPaused = newJoinsPaused
})
const actor = (sessionId: string) => ({ userId: 'owner', teamId: 'team', sessionId, locale: 'en' })

beforeEach(() => {
  memory = portabilityDb()
  registerOwnMeetingCredentialsResolver(undefined)
  for (const spy of [created, left, typed, status, details, configured, thread, turn, metered])
    spy.mockReset()

  const cfg = {
    apiKey: 'global-key',
    region: 'us-west-2' as const,
    webhookSecret: 'whsec_test',
    sttProvider: 'deepgram' as const,
    deepgramModel: 'nova-3',
    sttLanguage: 'multi',
    useSeparateStreams: false,
    allowedTeams: ['team'],
    botsPerTeamPerDay: 10,
    maxConcurrentBotsPerTeam: 1,
    waitingRoomTimeoutSeconds: 300,
    nooneJoinedTimeoutSeconds: 300,
    maxDurationSeconds: 7_200,
  }

  config.meetings.recall = cfg
  configured.mockReturnValue(cfg)
  created.mockResolvedValue('recall-bot-1')
  left.mockResolvedValue()
  typed.mockResolvedValue()
  status.mockResolvedValue({ joined: true, last: { code: 'in_call_recording', sub_code: null } })
  details.mockResolvedValue({
    joined: true,
    last: { code: 'in_call_recording', sub_code: null },
    changes: [],
  })
  turn.mockResolvedValue({ status: 'started', run: Promise.resolve(undefined) })
  metered.mockResolvedValue()
  thread.mockImplementation((from, _prompt, title) => {
    memory.rows('agent_conversations').push({
      _id: 'meeting-task',
      sessionId: 'meeting-task',
      userId: from.userId,
      teamId: from.teamId,
      title,
      parentSessionId: from.sessionId,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })

    return Promise.resolve({
      threadId: 'meeting-task',
      _links: { web: '/teams/team/agent/meeting-task' },
    } as never)
  })
  memory.rows('agent_conversations').push({
    _id: 'bot',
    sessionId: 'bot',
    userId: 'owner',
    teamId: 'team',
    title: 'Ada',
    avatar: '07-ada',
  })
})

afterAll(() => {
  registerOwnMeetingCredentialsResolver(undefined)
  config.meetings.recall = realRecall
  for (const spy of [
    created,
    left,
    typed,
    status,
    details,
    configured,
    thread,
    member,
    turn,
    metered,
  ])
    spy.mockRestore()
})

describe('billable timeline helpers', () => {
  test('extractRecallTimeline captures joining_call (including waiting room) through call_ended', () => {
    const timeline = extractRecallTimeline([
      { code: 'joining_call', created_at: '2026-12-16T10:00:00Z' },
      { code: 'in_waiting_room', created_at: '2026-12-16T10:00:05Z' },
      { code: 'in_call_recording', created_at: '2026-12-16T10:04:00Z' },
      { code: 'call_ended', sub_code: 'everyone_left', created_at: '2026-12-16T10:10:00Z' },
      { code: 'done', created_at: '2026-12-16T10:10:05Z' },
    ])

    expect(timeline.joined).toBe(true)
    expect(timeline.joiningAt?.toISOString()).toBe('2026-12-16T10:00:00.000Z')
    expect(timeline.joinedAt?.toISOString()).toBe('2026-12-16T10:04:00.000Z')
    expect(timeline.endedAt?.toISOString()).toBe('2026-12-16T10:10:00.000Z')
    expect(
      computeBillableSeconds({
        createdAt: new Date('2026-12-16T09:59:58Z'),
        joiningAt: timeline.joiningAt,
        endedAt: timeline.endedAt!,
      }),
    ).toBe(600)
  })
})

describe('meeting_bots persistence & anti-orphan lifecycle', () => {
  test('writes pending record BEFORE createMeetingBot and marks failed if Recall rejects', async () => {
    let seenBeforeCreate = 0

    created.mockImplementation(async () => {
      seenBeforeCreate = (await meetingBots().find({}).toArray()).length
      throw new Error('recall 502')
    })

    await expect(joinMeeting(actor('bot'), 'https://meet.google.com/abc-defg-hij')).rejects.toThrow(
      'recall 502',
    )
    expect(seenBeforeCreate).toBe(1)
    const [doc] = await meetingBots().find({}).toArray()

    expect(doc).toMatchObject({
      teamId: 'team',
      userId: 'owner',
      accountKind: 'ours',
      status: 'failed',
      billableSeconds: 0,
      settlementStatus: 'not_applicable',
    })
  })

  test('keeps active orphan record when createAgentThread and leaveMeeting both fail, then reconciler cleans it up', async () => {
    thread.mockRejectedValueOnce(new Error('db blip'))
    left.mockRejectedValueOnce(new Error('recall timeout'))

    await expect(joinMeeting(actor('bot'), 'https://meet.google.com/abc-defg-hij')).rejects.toThrow(
      'db blip',
    )

    const [orphan] = await meetingBots().find({}).toArray()

    expect(orphan).toMatchObject({
      botId: 'recall-bot-1',
      status: 'active',
    })
    expect(orphan?.sessionId).toBeUndefined()

    // Reconciler removes the orphan once past ORPHAN_GRACE_MS.
    const result = await reconcileMeetingBots(
      10 * 60_000,
      orphan!.createdAt.getTime() + ORPHAN_GRACE_MS + 5_000,
    )

    expect(result.ended).toBe(1)
    expect(left).toHaveBeenCalledTimes(2)
    const [cleaned] = await meetingBots().find({}).toArray()

    expect(cleaned?.status).toBe('ended')
    expect(cleaned?.lastStatusSubCode).toBe('orphan_reconciled')
  })
})

describe('end-of-call metering & unified reconciler', () => {
  test('call_ended records billable duration (incl. waiting room) and emits idempotent meetings metering once', async () => {
    await joinMeeting(actor('bot'), 'https://meet.google.com/abc-defg-hij')
    details.mockResolvedValue({
      joined: true,
      last: { code: 'call_ended', sub_code: 'timeout_exceeded_everyone_left' },
      changes: [
        { code: 'joining_call', created_at: '2026-12-16T10:00:00Z' },
        { code: 'in_waiting_room', created_at: '2026-12-16T10:00:10Z' },
        { code: 'in_call_recording', created_at: '2026-12-16T10:03:00Z' },
        {
          code: 'call_ended',
          sub_code: 'timeout_exceeded_everyone_left',
          created_at: '2026-12-16T10:15:00Z',
        },
      ],
    })

    await handleRecallEvent('delivery-end-1', {
      event: 'bot.call_ended',
      data: {
        data: { code: 'call_ended', sub_code: 'timeout_exceeded_everyone_left' },
        bot: { id: 'recall-bot-1' },
      },
    })

    const [doc] = await meetingBots().find({}).toArray()

    expect(doc).toMatchObject({
      botId: 'recall-bot-1',
      status: 'ended',
      joined: true,
      billableSeconds: 900,
      settlementStatus: 'pending',
    })
    expect(doc?.meteredAt).toBeInstanceOf(Date)
    expect(metered).toHaveBeenCalledTimes(1)
    expect(metered).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: 'recall-bot-1',
        payerUserId: 'owner',
        teamId: 'team',
        parentBotSessionId: 'bot',
        keySource: 'ours',
        seconds: 900,
        ok: true,
      }),
    )

    // Re-running finalizeMeetingBot is idempotent and does not emit metering again.
    await finalizeMeetingBot('recall-bot-1')
    expect(metered).toHaveBeenCalledTimes(1)
  })

  test('reconciler settles bots whose end webhook was lost and cuts bots past capSeconds (2h)', async () => {
    config.meetings.newJoinsPaused = true
    const start = Date.parse('2026-12-16T10:00:00Z')
    const endedOnRecall = await createPendingMeetingBot({
      teamId: 'team',
      userId: 'owner',
      parentBotSessionId: 'bot',
      botName: 'Ada',
      meetingUrl: 'https://meet.google.com/lost-hook',
      platform: 'google_meet',
      accountKind: 'ours',
      bindingId: null,
      region: 'us-west-2',
      capSeconds: 7_200,
      createdAt: new Date(start),
    })

    await meetingBots().updateOne(
      { _id: endedOnRecall._id },
      { $set: { botId: 'bot-lost-hook', status: 'active', sessionId: 'task-1' } },
    )
    memory.rows('agent_conversations').push({
      _id: 'task-1',
      sessionId: 'task-1',
      userId: 'owner',
      teamId: 'team',
      createdAt: new Date(start),
      lastActiveAt: new Date(start),
      meeting: { botId: 'bot-lost-hook', botName: 'Ada', url: 'https://meet.google.com/lost-hook' },
    })

    const overCap = await createPendingMeetingBot({
      teamId: 'team',
      userId: 'owner',
      parentBotSessionId: 'bot',
      botName: 'Ada',
      meetingUrl: 'https://meet.google.com/over-cap',
      platform: 'google_meet',
      accountKind: 'ours',
      bindingId: null,
      region: 'us-west-2',
      capSeconds: 7_200,
      createdAt: new Date(start),
    })

    await meetingBots().updateOne(
      { _id: overCap._id },
      { $set: { botId: 'bot-over-cap', status: 'active', sessionId: 'task-2' } },
    )
    memory.rows('agent_conversations').push({
      _id: 'task-2',
      sessionId: 'task-2',
      userId: 'owner',
      teamId: 'team',
      createdAt: new Date(start),
      lastActiveAt: new Date(start),
      meeting: { botId: 'bot-over-cap', botName: 'Ada', url: 'https://meet.google.com/over-cap' },
    })

    details.mockImplementation((botId) => {
      if (botId === 'bot-lost-hook')
        return Promise.resolve({
          joined: true,
          last: { code: 'done', sub_code: null },
          changes: [
            { code: 'joining_call', created_at: '2026-12-16T10:00:00Z' },
            { code: 'in_call_recording', created_at: '2026-12-16T10:00:30Z' },
            { code: 'call_ended', created_at: '2026-12-16T10:30:00Z' },
          ],
        })

      return Promise.resolve({
        joined: true,
        last: { code: 'in_call_recording', sub_code: null },
        changes: [
          { code: 'joining_call', created_at: '2026-12-16T10:00:00Z' },
          { code: 'in_call_recording', created_at: '2026-12-16T10:00:20Z' },
        ],
      })
    })

    const result = await reconcileMeetingBots(10 * 60_000, start + 125 * 60_000)

    expect(result.ended).toBe(2)
    expect(left).toHaveBeenCalledWith('bot-over-cap')
    expect(left).not.toHaveBeenCalledWith('bot-lost-hook')

    const lostDoc = await meetingBots().findOne({ botId: 'bot-lost-hook' })
    const capDoc = await meetingBots().findOne({ botId: 'bot-over-cap' })

    expect(lostDoc?.billableSeconds).toBe(1800)
    expect(capDoc?.billableSeconds).toBe(7500)
    expect(
      (await agentConversations().findOne({ sessionId: 'task-1' }))?.meeting?.endedAt,
    ).toBeInstanceOf(Date)
    expect(
      (await agentConversations().findOne({ sessionId: 'task-2' }))?.meeting?.endedAt,
    ).toBeInstanceOf(Date)
    expect(metered).toHaveBeenCalledTimes(2)
  })

  test('reconciler retries unmetered ended bots', async () => {
    const endedAt = new Date('2026-12-16T10:20:00Z')
    const rec = await createPendingMeetingBot({
      teamId: 'team',
      userId: 'owner',
      parentBotSessionId: 'bot',
      botName: 'Ada',
      meetingUrl: 'https://meet.google.com/retry-meter',
      platform: 'google_meet',
      accountKind: 'own',
      bindingId: 'byok-1',
      region: 'eu-central-1',
      capSeconds: 7_200,
      createdAt: new Date('2026-12-16T10:00:00Z'),
    })

    await meetingBots().updateOne(
      { _id: rec._id },
      {
        $set: { botId: 'bot-retry', status: 'ended', endedAt, joined: true, billableSeconds: 1200 },
      },
    )

    const result = await reconcileMeetingBots(10 * 60_000, endedAt.getTime() + 60_000)

    expect(result.metered).toBe(1)
    expect(metered).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: 'bot-retry',
        keySource: 'own',
        seconds: 1200,
      }),
    )
    expect((await meetingBots().findOne({ botId: 'bot-retry' }))?.meteredAt).toBeInstanceOf(Date)
  })
})

describe('per-bot credential resolution', () => {
  test('leaveMeetingByBotId and chatInMeeting resolve BYOK credentials from the bot record', async () => {
    config.meetings.newJoinsPaused = true
    registerOwnMeetingCredentialsResolver(async (record) =>
      record.bindingId === 'byok-eu'
        ? { apiKey: 'byok-secret-key', region: 'eu-central-1' }
        : undefined,
    )
    const rec = await createPendingMeetingBot({
      teamId: 'team',
      userId: 'owner',
      parentBotSessionId: 'bot',
      botName: 'Ada',
      meetingUrl: 'https://meet.google.com/eu-call',
      platform: 'google_meet',
      accountKind: 'own',
      bindingId: 'byok-eu',
      region: 'eu-central-1',
      capSeconds: 7_200,
    })

    await meetingBots().updateOne(
      { _id: rec._id },
      { $set: { botId: 'bot-eu-1', status: 'active', sessionId: 'eu-task' } },
    )
    memory.rows('agent_conversations').push({
      _id: 'eu-task',
      sessionId: 'eu-task',
      userId: 'owner',
      teamId: 'team',
      parentSessionId: 'bot',
      meeting: { botId: 'bot-eu-1', botName: 'Ada', url: 'https://meet.google.com/eu-call' },
    })

    expect(await resolveMeetingBotCredentials('bot-eu-1')).toEqual({
      apiKey: 'byok-secret-key',
      region: 'eu-central-1',
    })

    await chatInMeeting(actor('eu-task'), 'Hello from EU')
    expect(typed).toHaveBeenCalledWith('bot-eu-1', 'Hello from EU', {
      apiKey: 'byok-secret-key',
      region: 'eu-central-1',
    })

    await leaveMeetingByBotId('bot-eu-1')
    expect(left).toHaveBeenCalledWith('bot-eu-1', {
      apiKey: 'byok-secret-key',
      region: 'eu-central-1',
    })
  })
})
