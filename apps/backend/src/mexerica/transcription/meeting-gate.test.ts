// The per-person meetings switch (MEP-944): off keeps the Bot out; on, with either provider picked,
// the Bot joins and everyone in the call still gets the pinned notice.
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as threads from '@/lib/agent/thread-bridge'
import { AppError } from '@/lib/errors'
import * as identity from '@/lib/identity'
import { joinMeeting } from '@/lib/meetings/meetings'
import { meetingJoinNotice } from '@/lib/meetings/notice'
import * as recall from '@/lib/meetings/recall'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { assertMeetingTranscription } from './meeting-gate'
import { readPreference } from './preferences'

import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
const realCreate = recall.createMeetingBot
const created = spyOn(recall, 'createMeetingBot')
const configured = spyOn(recall, 'recallConfig')
const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'member' } as never)
const thread = spyOn(threads, 'createAgentThread')
const enabled = config.mexericaTranscription.enabled
const realFetch = globalThis.fetch
const realRecall = config.meetings.recall

const actor = { userId: 'owner', teamId: 'team', sessionId: 'bot', locale: 'pt-BR' }
const choose = (provider: string, meetings: boolean) =>
  memory.rows('mexerica_transcription_preferences').push({
    _id: 'owner',
    provider,
    sources: { whatsapp: true, files: true, meetings },
  })

beforeEach(() => {
  memory = portabilityDb()
  created.mockReset()
  created.mockResolvedValue('recall-bot')
  configured.mockReturnValue({
    allowedTeams: ['team'],
    botsPerTeamPerDay: 10,
    maxConcurrentBotsPerTeam: 1,
    waitingRoomTimeoutSeconds: 300,
    nooneJoinedTimeoutSeconds: 300,
    maxDurationSeconds: 7_200,
  } as never)
  thread.mockImplementation((from, _prompt, title) => {
    memory.rows('agent_conversations').push({
      _id: 'meeting',
      sessionId: 'meeting',
      userId: from.userId,
      teamId: from.teamId,
      title,
      parentSessionId: from.sessionId,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })

    return Promise.resolve({ threadId: 'meeting', _links: { web: '/m' } } as never)
  })
  memory.rows('agent_conversations').push({
    _id: 'bot',
    sessionId: 'bot',
    userId: 'owner',
    teamId: 'team',
    title: 'Ada',
    avatar: '07-ada',
  })
  Object.assign(config.mexericaTranscription, { enabled: true })
})

afterEach(() => {
  Object.assign(config.mexericaTranscription, { enabled })
  globalThis.fetch = realFetch
  config.meetings.recall = realRecall
})

afterAll(() => {
  for (const spy of [created, configured, member, thread]) spy.mockRestore()
})

describe('the meetings switch', () => {
  test('nothing saved keeps today: the Bot joins', async () => {
    await joinMeeting(actor, 'https://meet.example.com/abc')
    expect(created).toHaveBeenCalledTimes(1)
  })

  test('off keeps the Bot out with its own code, before the meeting provider is asked', async () => {
    choose('mamute', false)
    const refused = await joinMeeting(actor, 'https://meet.example.com/abc').catch((e) => e)

    expect(refused).toBeInstanceOf(AppError)
    expect((refused as AppError).code).toBe('meeting_transcription_off')
    expect(created).not.toHaveBeenCalled()
  })

  test('with transcription off on this server the switch changes nothing', async () => {
    Object.assign(config.mexericaTranscription, { enabled: false })
    expect(
      await assertMeetingTranscription('owner', () =>
        Promise.resolve(readPreference({ sources: { meetings: false } })),
      ),
    ).toBeUndefined()
  })

  test('with either provider picked, everyone in the call is told, pinned', async () => {
    config.meetings.recall = {
      apiKey: 'key',
      region: 'us-west-2',
      webhookSecret: 'whsec_x',
      sttProvider: 'deepgram',
      deepgramModel: 'nova-3',
      sttLanguage: 'multi',
      useSeparateStreams: false,
      allowedTeams: ['*'],
      botsPerTeamPerDay: 20,
      maxConcurrentBotsPerTeam: 1,
      waitingRoomTimeoutSeconds: 300,
      nooneJoinedTimeoutSeconds: 300,
      maxDurationSeconds: 7_200,
    }
    for (const provider of ['mamute', 'deepgram']) {
      memory = portabilityDb()
      memory.rows('agent_conversations').push({
        _id: 'bot',
        sessionId: 'bot',
        userId: 'owner',
        teamId: 'team',
        title: 'Ada',
        avatar: '07-ada',
      })
      choose(provider, true)
      created.mockClear()
      await joinMeeting(actor, 'https://meet.example.com/abc')
      const input = created.mock.calls[0]![0]
      let sent: { chat?: unknown } = {}

      globalThis.fetch = ((_url: string, init: RequestInit) => {
        sent = JSON.parse(init.body as string) as typeof sent

        return Promise.resolve(new Response(JSON.stringify({ id: 'recall-bot' }), { status: 201 }))
      }) as unknown as typeof fetch
      await realCreate(input, { apiKey: 'key', region: 'us-west-2' } as never)
      expect(sent.chat).toEqual({
        on_bot_join: { send_to: 'everyone', message: meetingJoinNotice('Ada', 'pt-BR'), pin: true },
      })
    }
  })
})
