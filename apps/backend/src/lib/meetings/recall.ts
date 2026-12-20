// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import {
  buildRecallTranscriptProvider,
  DEFAULT_SEPARATE_STREAMS,
  RECALL_REGIONS,
} from '@/config/meetings'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { meetingJoinNotice } from './notice'
import { SILENT_MP3_B64 } from './voice-output'

import type { RecallCredentials, RecallStatusChange } from './bot-store'
import type { MeetingsConfig } from '@/config/meetings'

type Recall = NonNullable<MeetingsConfig['recall']>

export const OUT_OF_CALL_CODES = new Set([
  'call_ended',
  'done',
  'fatal',
  'analysis_done',
  'analysis_failed',
  'media_expired',
])

export { verifyRecallSignature } from './webhook-auth'

export function recallConfig(): Recall {
  const recall = config.meetings.recall

  if (!recall)
    throw new AppError(503, 'meetings_not_configured', 'Meetings are not set up on this server')

  return recall
}

// Recall answers 401 for a bad API key and 402 when the account is out of credit: no bot joins
// any call until someone fixes the account.
const ACCOUNT_STATUSES = new Set([401, 402])

function recallCode(body: string): string | undefined {
  try {
    const { code } = JSON.parse(body) as { code?: unknown }

    return typeof code === 'string' ? code : undefined
  } catch {
    return undefined
  }
}

/** One log line for every meeting bot failure (`request_failed`, `fatal`, `failed_before_join`, `join_timeout`). */
export function logMeetingBotFailure(
  reason: 'request_failed' | 'fatal' | 'failed_before_join' | 'join_timeout',
  details: {
    path?: string
    status?: number
    code?: string | null
    sub_code?: string | null
    bot_id?: string
    session_id?: string
    platform?: string
  },
): void {
  logEvent('warn', 'meeting_bot.failed', {
    reason,
    ...details,
    account_level: details.status !== undefined && ACCOUNT_STATUSES.has(details.status),
  })
}

/** Extracts the upstream Recall.ai HTTP status from a `recall_error` AppError, if present. */
export function recallErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof AppError) || !error.details || typeof error.details !== 'object')
    return undefined
  const status = (error.details as { recallStatus?: unknown }).recallStatus

  return typeof status === 'number' ? status : undefined
}

/** A GET without `body`. `done` names the Recall error code that means it is already done. */
async function recallFetch(
  path: string,
  body?: object,
  done?: string,
  creds?: RecallCredentials,
): Promise<unknown> {
  const target = creds ?? recallConfig()

  if (!(RECALL_REGIONS as readonly string[]).includes(target.region)) {
    throw new AppError(
      400,
      'invalid_recall_region',
      `Recall.ai region must be one of: ${RECALL_REGIONS.join(', ')}`,
    )
  }
  const response = await fetch(`https://${target.region}.recall.ai/api/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: target.apiKey, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    // The webhook handler waits on a status read, so a hung Recall must not hold it.
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok) {
    const text = await response.text()
    const code = recallCode(text)

    if (done && code === done) return
    logMeetingBotFailure('request_failed', { path, status: response.status, code })
    throw new AppError(502, 'recall_error', `Recall.ai ${path} failed: ${text}`, {
      recallStatus: response.status,
      ...(code ? { recallCode: code } : {}),
    })
  }

  const raw = await response.text()

  return raw ? JSON.parse(raw) : undefined
}

/** Validates a Recall.ai API key + region with a lightweight read (`GET /api/v1/bot/?limit=1`). */
export async function testRecallCredentials(creds: RecallCredentials): Promise<{ ok: true }> {
  try {
    await recallFetch('/bot/?limit=1', undefined, undefined, creds)

    return { ok: true }
  } catch (error) {
    const status = recallErrorStatus(error)

    if (status === 401 || status === 403)
      throw new AppError(
        400,
        'recall_key_invalid',
        'Recall.ai rejected this API key for the selected region.',
      )
    if (status === 402)
      throw new AppError(
        402,
        'recall_account_out_of_credit',
        'This Recall.ai account has no remaining credits.',
      )
    throw error
  }
}

/** Sends a bot into the meeting; its transcript and chat arrive at `webhookUrl`. */
export async function createMeetingBot(
  input: {
    meetingUrl: string
    botName: string
    face: string
    webhookUrl: string
    locale?: string
    transcriptProvider?: Record<string, unknown>
    sttLanguage?: string
    useSeparateStreams?: boolean
    enableAudioOutput?: boolean
    waitingRoomTimeoutSeconds?: number
    nooneJoinedTimeoutSeconds?: number
  },
  creds?: RecallCredentials,
): Promise<string> {
  const recall = config.meetings.recall
  const waitingRoomTimeout =
    input.waitingRoomTimeoutSeconds ?? recall?.waitingRoomTimeoutSeconds ?? 300
  const nooneJoinedTimeout =
    input.nooneJoinedTimeoutSeconds ?? recall?.nooneJoinedTimeoutSeconds ?? 300
  const transcriptProvider =
    input.transcriptProvider ??
    buildRecallTranscriptProvider({
      explicitProvider: recall?.transcriptProvider,
      sttProvider: recall?.sttProvider,
      deepgramModel: recall?.deepgramModel,
      language: input.sttLanguage ?? recall?.sttLanguage,
    })
  const useSeparateStreams =
    input.useSeparateStreams ?? recall?.useSeparateStreams ?? DEFAULT_SEPARATE_STREAMS
  const enableAudioOutput = input.enableAudioOutput ?? true
  const image = { kind: 'jpeg', b64_data: input.face }
  const bot = (await recallFetch(
    '/bot/',
    {
      meeting_url: input.meetingUrl,
      bot_name: input.botName,
      automatic_video_output: { in_call_recording: image, in_call_not_recording: image },
      ...(enableAudioOutput
        ? {
            // Prerequisite for POST /bot/{id}/output_audio/: plays ~104 ms of silence so the bot
            // stays completely mute until explicitly invoked on demand (MEP-832).
            automatic_audio_output: {
              in_call_recording: { data: { kind: 'mp3', b64_data: SILENT_MP3_B64 } },
            },
          }
        : {}),
      // Everyone in the call is told once, pinned for whoever joins later, what the bot is.
      chat: {
        on_bot_join: {
          send_to: 'everyone',
          message: meetingJoinNotice(input.botName, input.locale),
          pin: true,
        },
      },
      // Recall leaves an empty call in seconds by default; this also caps waiting-room and empty-call
      // waits (which Recall bills from joining_call) and leaves calls where only notetakers remain.
      // Bots are told by name only: people who just type in the chat never count as bots.
      automatic_leave: {
        waiting_room_timeout: waitingRoomTimeout,
        noone_joined_timeout: nooneJoinedTimeout,
        bot_detection: {
          // Recall has no switch for its activity check and fills in a default when it is left out,
          // so it is set to start a day into the call, which no call reaches.
          using_participant_events: { timeout: 600, activate_after: 86_400 },
          using_participant_names: {
            matches: ['notetaker', 'recorder', 'assistant'],
            timeout: 60,
            activate_after: 60,
          },
        },
      },
      recording_config: {
        // Zero data retention: only the real-time stream is used, so Recall keeps no media.
        retention: null,
        transcript: {
          provider: transcriptProvider,
          diarization: { use_separate_streams_when_available: useSeparateStreams },
        },
        realtime_endpoints: [
          {
            type: 'webhook',
            url: input.webhookUrl,
            events: ['transcript.data', 'participant_events.chat_message'],
          },
        ],
      },
    },
    undefined,
    creds,
  )) as { id: string }

  return bot.id
}

export async function sendMeetingChat(botId: string, message: string, creds?: RecallCredentials) {
  await recallFetch(
    `/bot/${botId}/send_chat_message/`,
    { message: message.slice(0, 4096) },
    undefined,
    creds,
  )
}

/** Plays an MP3 audio clip in the call via Recall `POST /api/v1/bot/{id}/output_audio/`. */
export async function sendMeetingAudio(
  botId: string,
  mp3Base64: string,
  creds?: RecallCredentials,
) {
  await recallFetch(
    `/bot/${botId}/output_audio/`,
    { kind: 'mp3', b64_data: mp3Base64 },
    undefined,
    creds,
  )
}

export async function leaveMeeting(botId: string, creds?: RecallCredentials) {
  await recallFetch(`/bot/${botId}/leave_call/`, {}, 'cannot_command_unstarted_bot', creds)
}

/** Full status history from Recall, including timestamps for billable duration settlement. */
export async function meetingBotDetails(botId: string, creds?: RecallCredentials) {
  const bot = (await recallFetch(`/bot/${botId}/`, undefined, undefined, creds)) as {
    status_changes?: RecallStatusChange[]
  }
  const changes = bot.status_changes ?? []

  return {
    joined: changes.some(({ code }) => code.startsWith('in_call')),
    last: changes.at(-1),
    changes,
  }
}

/** Whether the bot ever got into its call, and the last status Recall gave it. */
export async function meetingBotStatus(botId: string, creds?: RecallCredentials) {
  const { joined, last } = await meetingBotDetails(botId, creds)

  return { joined, last }
}
