// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'
import { buildRecallTranscriptProvider, DEFAULT_SEPARATE_STREAMS } from '@/config/meetings'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { meetingJoinNotice } from './notice'

import type { RecallCredentials, RecallStatusChange } from './bot-store'
import type { MeetingsConfig } from '@/config/meetings'

type Recall = NonNullable<MeetingsConfig['recall']>

/** Recall status codes indicating a bot is no longer in its call. */
export const OUT_OF_CALL_CODES = new Set([
  'call_ended',
  'done',
  'fatal',
  'analysis_done',
  'analysis_failed',
  'media_expired',
])

const MAX_SKEW_SECONDS = 5 * 60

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

/**
 * One log line for every meeting bot that did not make it: Recall refused a request, gave up
 * on the bot, its call ended before it got in, or it never got in. Any reason counts; Recall's
 * codes are only there to read.
 */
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

/** A GET without `body`. `done` names the Recall error code that means it is already done. */
async function recallFetch(
  path: string,
  body?: object,
  done?: string,
  creds?: RecallCredentials,
): Promise<unknown> {
  const target = creds ?? recallConfig()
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
    throw new AppError(502, 'recall_error', `Recall.ai ${path} failed: ${text}`)
  }

  return response.json()
}

/** Sends a bot into the meeting; its transcript and chat arrive at `webhookUrl`. */
export async function createMeetingBot(
  input: {
    meetingUrl: string
    botName: string
    /** Base64 JPEG the bot shows as its camera. */
    face: string
    webhookUrl: string
    /** Caller's Mexerica locale (BCP 47), used for the pinned join notice. */
    locale?: string
    /** Optional override for BYOK or workspace-specific provider/timeouts. */
    transcriptProvider?: Record<string, unknown>
    /** Optional language override for STT (`multi`, `pt-BR`, `en`, etc.). */
    sttLanguage?: string
    /** Override separate-stream diarization (default false for fixed 1x STT cost). */
    useSeparateStreams?: boolean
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
  const image = { kind: 'jpeg', b64_data: input.face }
  const bot = (await recallFetch(
    '/bot/',
    {
      meeting_url: input.meetingUrl,
      bot_name: input.botName,
      automatic_video_output: { in_call_recording: image, in_call_not_recording: image },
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

export async function sendMeetingChat(
  botId: string,
  message: string,
  creds?: RecallCredentials,
): Promise<void> {
  await recallFetch(
    `/bot/${botId}/send_chat_message/`,
    { message: message.slice(0, 4096) },
    undefined,
    creds,
  )
}

export async function leaveMeeting(botId: string, creds?: RecallCredentials): Promise<void> {
  // Recall calls a bot whose call already ended "unstarted": it is out either way.
  await recallFetch(`/bot/${botId}/leave_call/`, {}, 'cannot_command_unstarted_bot', creds)
}

/** Full status history from Recall, including timestamps for billable duration settlement. */
export async function meetingBotDetails(
  botId: string,
  creds?: RecallCredentials,
): Promise<{
  joined: boolean
  last?: RecallStatusChange
  changes: RecallStatusChange[]
}> {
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

/** Recall signs `id.timestamp.body` with the workspace secret (Standard Webhooks). */
export function verifyRecallSignature(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  body: string,
  now = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers

  if (!id || !timestamp || !signature || !secret.startsWith('whsec_')) return false
  const skew = Math.abs(now / 1000 - Number(timestamp))

  if (!Number.isFinite(skew) || skew > MAX_SKEW_SECONDS) return false
  const expected = createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest()

  return signature.split(' ').some((versioned) => {
    const [version, value] = versioned.split(',')
    const given = Buffer.from(value ?? '', 'base64')

    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
  })
}
