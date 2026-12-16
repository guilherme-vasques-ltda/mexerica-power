import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as turns from '@/lib/agent/conversation-turn'
import * as identity from '@/lib/identity'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import {
  attachCreatedMeetingBot,
  createPendingMeetingBot,
  findMeetingBotByBotId,
} from './bot-store'
import { handleRecallEvent, speakInMeeting } from './meetings'
import { createMeetingBot, sendMeetingAudio } from './recall'
import { isMeetingSafeTool } from './restricted-profile'
import {
  ECHO_SUPPRESSION_MARGIN_MS,
  estimateMp3DurationMs,
  googleTtsLanguageCode,
  MEETING_SPEECH_MAX_CHARS,
  SILENT_MP3_B64,
  trimSpokenReply,
} from './voice-output'
import { speechWakeLimiter } from './wake-detector'

import type { RecallEvent } from './meetings'
import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const realFetch = globalThis.fetch
const realMeetings = { ...config.meetings }
const realSkyberga = {
  ...config.mexericaSkyberga,
  liveKeys: { ...config.mexericaSkyberga.liveKeys },
}
const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'member' } as never)
const turn = spyOn(turns, 'startConversationTurn')

beforeEach(() => {
  memory = portabilityDb()
  turn.mockReset()
  turn.mockResolvedValue({ run: Promise.resolve() } as never)
  member.mockResolvedValue({ role: 'member' } as never)
  config.meetings.recall = {
    apiKey: 'recall-global-key',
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
  config.meetings.googleTtsApiKey = 'google-tts-test-key'
  config.mexericaSkyberga.liveKeys.gemini_live = undefined
})

afterEach(() => {
  globalThis.fetch = realFetch
  config.meetings.recall = realMeetings.recall
  config.meetings.googleTtsApiKey = realMeetings.googleTtsApiKey
  config.mexericaSkyberga.liveKeys.gemini_live = realSkyberga.liveKeys.gemini_live
  speechWakeLimiter.clear('bot-voice-1')
  speechWakeLimiter.clear('bot-voice-fallback')
})

afterAll(() => {
  member.mockRestore()
  turn.mockRestore()
})

describe('MEP-832: meeting voice output V1 (output_audio + Google TTS)', () => {
  test('arms Recall automatic_audio_output with a valid minimal silent MP3 clip by default', async () => {
    const raw = Buffer.from(SILENT_MP3_B64, 'base64')

    expect(raw.byteLength).toBe(416)
    expect(raw[0]).toBe(0xff)
    expect(raw[1]).toBe(0xfb)
    expect(raw[2]).toBe(0x10)
    expect(raw[3]).toBe(0xc4)

    let sent: Record<string, unknown> = {}

    globalThis.fetch = ((_url: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string) as Record<string, unknown>

      return Promise.resolve(new Response(JSON.stringify({ id: 'bot-armed' })))
    }) as unknown as typeof fetch

    await createMeetingBot({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      botName: 'Mexerica',
      face: 'jpeg',
      webhookUrl: 'https://example.com/meetings/recall/webhook',
    })

    expect(sent.automatic_audio_output).toEqual({
      in_call_recording: { data: { kind: 'mp3', b64_data: SILENT_MP3_B64 } },
    })
  })

  test('sendMeetingAudio posts MP3 base64 to /bot/{id}/output_audio/ and accepts empty 200', async () => {
    let calledUrl = ''
    let sentBody: unknown

    globalThis.fetch = ((url: string, init: RequestInit) => {
      calledUrl = url
      sentBody = JSON.parse(init.body as string)

      return Promise.resolve(new Response('', { status: 200 }))
    }) as unknown as typeof fetch

    await sendMeetingAudio('bot-123', SILENT_MP3_B64)
    expect(calledUrl).toBe('https://us-west-2.recall.ai/api/v1/bot/bot-123/output_audio/')
    expect(sentBody).toEqual({ kind: 'mp3', b64_data: SILENT_MP3_B64 })
  })

  test('trims long replies to ~20s cap on a clean boundary and maps all 10 Mexerica locales', () => {
    const long = 'We reviewed the Q4 rollout timeline and confirmed the release date. '.repeat(8)
    const trimmed = trimSpokenReply(long)

    expect(trimmed.length).toBeLessThanOrEqual(MEETING_SPEECH_MAX_CHARS)
    expect(trimmed.endsWith('.')).toBe(true)

    expect(googleTtsLanguageCode('pt-BR')).toBe('pt-BR')
    expect(googleTtsLanguageCode('en-US')).toBe('en-US')
    expect(googleTtsLanguageCode('es-419')).toBe('es-ES')
    expect(googleTtsLanguageCode('fr-CA')).toBe('fr-FR')
    expect(googleTtsLanguageCode('id-ID')).toBe('id-ID')
    expect(googleTtsLanguageCode('zh-CN')).toBe('cmn-CN')
    expect(googleTtsLanguageCode('zh-TW')).toBe('cmn-TW')
    expect(googleTtsLanguageCode('ja-JP')).toBe('ja-JP')
    expect(googleTtsLanguageCode('ko-KR')).toBe('ko-KR')
    expect(googleTtsLanguageCode('th-TH')).toBe('th-TH')
    expect(estimateMp3DurationMs(8_000, 40)).toBeGreaterThanOrEqual(3_200)
  })

  test('speakInMeeting synthesizes via Google TTS, suppresses self-echo wakes, and sends output_audio', async () => {
    const actor = {
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'sess-voice-1',
      locale: 'pt-BR',
    }
    const fakeMp3 = Buffer.alloc(12_000, 0xaa).toString('base64')
    const calls: { url: string; body: Record<string, unknown> }[] = []
    let suppressedWhenAudioSent = false

    await memory.collection('agent_conversations').insertOne({
      sessionId: actor.sessionId,
      userId: actor.userId,
      teamId: actor.teamId,
      title: 'Meeting sync',
      createdAt: new Date(),
      meeting: {
        botId: 'bot-voice-1',
        botName: 'Mexerica',
        url: 'https://meet.google.com/abc-defg-hij',
        voiceMode: true,
      },
    })

    const pending = await createPendingMeetingBot({
      teamId: actor.teamId,
      userId: actor.userId,
      parentBotSessionId: 'parent-1',
      botName: 'Mexerica',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      platform: 'google_meet',
      accountKind: 'ours',
      bindingId: null,
      region: 'us-west-2',
      capSeconds: 7_200,
    })

    await attachCreatedMeetingBot(pending._id, 'bot-voice-1')

    globalThis.fetch = ((url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>

      calls.push({ url, body })
      if (new URL(url).hostname === 'texttospeech.googleapis.com') {
        return Promise.resolve(new Response(JSON.stringify({ audioContent: fakeMp3 })))
      }
      if (new URL(url).pathname.endsWith('/output_audio/')) {
        suppressedWhenAudioSent = speechWakeLimiter.isSuppressed('bot-voice-1')

        return Promise.resolve(new Response('', { status: 200 }))
      }

      return Promise.resolve(new Response(JSON.stringify({})))
    }) as unknown as typeof fetch

    const result = await speakInMeeting(actor, 'O prazo do lancamento continua sexta-feira.')

    expect(result).toMatchObject({
      spoken: true,
      languageCode: 'pt-BR',
    })
    expect(calls[0]?.url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize')
    expect(calls[0]?.url).not.toContain('openai.com')
    expect(calls[1]?.url).toBe('https://us-west-2.recall.ai/api/v1/bot/bot-voice-1/output_audio/')
    expect(suppressedWhenAudioSent).toBe(true)

    const updatedBot = await findMeetingBotByBotId('bot-voice-1')

    expect(updatedBot?.ttsCalls).toBe(1)
    expect(updatedBot?.ttsChars).toBe('O prazo do lancamento continua sexta-feira.'.length)

    // Anti-echo: a transcript arriving right after playback addressing the bot must NOT trigger a wake turn.
    expect(speechWakeLimiter.isSuppressed('bot-voice-1')).toBe(true)
    expect(speechWakeLimiter.tryAcquire('bot-voice-1')).toBe(false)
    expect(ECHO_SUPPRESSION_MARGIN_MS).toBeGreaterThanOrEqual(2_000)

    const echoEvent: RecallEvent = {
      event: 'transcript.data',
      data: {
        bot: { id: 'bot-voice-1' },
        data: {
          participant: { id: 9, name: 'Room Mic' },
          words: [{ text: 'Mexerica,' }, { text: 'o' }, { text: 'prazo' }, { text: 'continua' }],
        },
      },
    }

    await handleRecallEvent('del-echo-1', echoEvent)
    expect(turn).not.toHaveBeenCalled()
  })

  test('falls back cleanly to meeting_chat when TTS or output_audio fails without breaking the call', async () => {
    const actor = {
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'sess-voice-fb',
      locale: 'en-US',
    }

    await memory.collection('agent_conversations').insertOne({
      sessionId: actor.sessionId,
      userId: actor.userId,
      teamId: actor.teamId,
      title: 'Meeting sync',
      createdAt: new Date(),
      meeting: {
        botId: 'bot-voice-fallback',
        botName: 'Mexerica',
        url: 'https://meet.google.com/abc-defg-hij',
        voiceMode: true,
      },
    })

    const chatMessages: string[] = []

    globalThis.fetch = ((url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { message?: string }

      if (new URL(url).hostname === 'texttospeech.googleapis.com') {
        return Promise.resolve(new Response('tts down', { status: 503 }))
      }
      if (new URL(url).pathname.endsWith('/send_chat_message/')) {
        chatMessages.push(body.message ?? '')

        return Promise.resolve(new Response(JSON.stringify({ ok: true })))
      }

      return Promise.resolve(new Response('audio failed', { status: 500 }))
    }) as unknown as typeof fetch

    const ttsFallback = await speakInMeeting(actor, 'We can ship on Friday.')

    expect(ttsFallback).toMatchObject({
      spoken: false,
      fallback: 'chat',
      text: 'We can ship on Friday.',
    })
    expect(chatMessages).toEqual(['We can ship on Friday.'])

    // Missing Google TTS key also falls back cleanly to chat without throwing.
    config.meetings.googleTtsApiKey = undefined
    const noKeyFallback = await speakInMeeting(actor, 'Fallback without TTS key.')

    expect(noKeyFallback).toMatchObject({
      spoken: false,
      fallback: 'chat',
      reason: 'google_tts_key_not_configured',
    })
    expect(chatMessages).toEqual(['We can ship on Friday.', 'Fallback without TTS key.'])
  })

  test('keeps restricted call profile intact: meeting_speak is safe, private/external tools stay gated', () => {
    expect(isMeetingSafeTool('meeting_speak')).toBe(true)
    expect(isMeetingSafeTool('meeting_chat')).toBe(true)
    expect(isMeetingSafeTool('gmail_send')).toBe(false)
    expect(isMeetingSafeTool('drive_read')).toBe(false)
    expect(isMeetingSafeTool('bash')).toBe(false)
  })
})
