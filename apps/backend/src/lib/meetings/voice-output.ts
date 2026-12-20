import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { recordUsage } from '@/mexerica/metering/events'
import { mongoVoiceKeyStore } from '@/mexerica/voice/key-store'
import { speechText } from '@/mexerica/voice/speech'

import { meetingBots } from './bot-store'
import { matchMeetingLocale } from './notice'

import type { MeetingLocale } from './notice'
import type { KeySource } from '@/mexerica/metering/events'

/** Concise spoken reply cap (~20 seconds of natural speech in a live call). */
export const MEETING_SPEECH_MAX_CHARS = 350

/** Maximum MP3 payload accepted from TTS before forwarding to Recall `output_audio`. */
export const MEETING_SPEECH_MAX_MP3_BYTES = 2 * 1024 * 1024

/** Safety buffer added after estimated MP3 playback to suppress self-echo wakes. */
export const ECHO_SUPPRESSION_MARGIN_MS = 3_000

const GOOGLE_TTS_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize'
const GOOGLE_TTS_TIMEOUT_MS = 15_000
const MIN_PLAYBACK_MS = 2_500
const MAX_PLAYBACK_MS = 30_000

/**
 * Minimal valid silent MPEG-1 Layer III stream (4 frames @ 44.1 kHz, 32 kbps, mono = 416 bytes,
 * ~104 ms of silence). Passed to Recall's `automatic_audio_output.in_call_recording` as the API
 * prerequisite for calling `POST /api/v1/bot/{id}/output_audio/` later while keeping the bot mute.
 */
function buildSilentMp3Base64(): string {
  const frameSize = 104
  const frameCount = 4
  const buf = Buffer.alloc(frameSize * frameCount)

  for (let i = 0; i < frameCount; i++) {
    const offset = i * frameSize

    buf[offset] = 0xff
    buf[offset + 1] = 0xfb
    buf[offset + 2] = 0x10
    buf[offset + 3] = 0xc4
  }

  return buf.toString('base64')
}

export const SILENT_MP3_B64 = buildSilentMp3Base64()

const GOOGLE_TTS_LANG: Record<MeetingLocale, string> = {
  en: 'en-US',
  'pt-BR': 'pt-BR',
  'pt-PT': 'pt-PT',
  es: 'es-ES',
  'es-AR': 'es-US',
  fr: 'fr-FR',
  id: 'id-ID',
  'zh-CN': 'cmn-CN',
  'zh-TW': 'cmn-TW',
  ja: 'ja-JP',
  ko: 'ko-KR',
  th: 'th-TH',
  hi: 'hi-IN',
  it: 'it-IT',
  bn: 'bn-IN',
  ru: 'ru-RU',
  ur: 'ur-PK',
  // Google Cloud TTS does not publish a Guarani voice; fall back to regional Spanish (Paraguay/LatAm).
  gn: 'es-US',
  de: 'de-DE',
  pl: 'pl-PL',
  uk: 'uk-UA',
}

export function googleTtsLanguageCode(locale?: string): string {
  return GOOGLE_TTS_LANG[matchMeetingLocale(locale)]
}

/** Normalizes and trims a spoken reply to ~20s (<= MEETING_SPEECH_MAX_CHARS) on a clean boundary. */
export function trimSpokenReply(raw: string, maxChars = MEETING_SPEECH_MAX_CHARS): string {
  const validated = speechText(raw).replaceAll(/\s+/gu, ' ').trim()

  if (validated.length <= maxChars) return validated
  const slice = validated.slice(0, maxChars)
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
  )

  if (sentenceEnd >= Math.floor(maxChars * 0.5)) return slice.slice(0, sentenceEnd + 1).trim()
  const wordEnd = slice.lastIndexOf(' ')

  if (wordEnd >= Math.floor(maxChars * 0.6)) return `${slice.slice(0, wordEnd).trim()}…`

  return slice.trim()
}

/**
 * Conservative playback duration estimate in ms from MP3 size and text length so anti-echo
 * suppression stays active for the full utterance even across varying TTS bitrates.
 */
export function estimateMp3DurationMs(mp3Bytes: number, textLength: number): number {
  const fromBytesMs = Math.ceil((mp3Bytes / 4_000) * 1000)
  const fromTextMs = Math.ceil(textLength * 80)

  return Math.min(MAX_PLAYBACK_MS, Math.max(MIN_PLAYBACK_MS, fromBytesMs, fromTextMs))
}

export type ResolvedGoogleTtsKey = {
  apiKey: string
  keySource: KeySource
}

/**
 * Resolves a Google TTS API key without ever falling back to OpenAI TTS (MEP-202):
 * 1) caller's personal Google voice key in `mexerica_voice_keys` (`status === 'ok'`)
 * 2) server Google TTS key (`MEETING_GOOGLE_TTS_API_KEY` or `MEXERICA_SKYBERGA_GEMINI_LIVE_API_KEY`)
 */
export async function resolveMeetingGoogleTtsKey(
  userId: string,
): Promise<ResolvedGoogleTtsKey | null> {
  try {
    const stored = await mongoVoiceKeyStore().get(userId, 'google')

    if (stored && stored.status === 'ok') {
      const apiKey = decryptLinearSecret(stored.secret).trim()

      if (apiKey) return { apiKey, keySource: 'own' }
    }
  } catch {
    // Missing DB or sealer in minimal test/self-host envs falls through to server key.
  }

  const serverKey =
    config.meetings.googleTtsApiKey?.trim() || config.mexericaSkyberga.liveKeys.gemini_live?.trim()

  if (serverKey) return { apiKey: serverKey, keySource: 'ours' }

  return null
}

export type SynthesizedMeetingAudio = {
  text: string
  mp3Base64: string
  byteLength: number
  estimatedDurationMs: number
  languageCode: string
}

/**
 * Synthesizes concise meeting speech directly to MP3 via Google Cloud Text-to-Speech.
 * Never logs or echoes the API key; throws AppError on failure so callers fall back to chat.
 */
export async function synthesizeMeetingSpeechMp3(input: {
  text: string
  apiKey: string
  locale?: string
  upstream?: typeof fetch
}): Promise<SynthesizedMeetingAudio> {
  const text = trimSpokenReply(input.text)
  const languageCode = googleTtsLanguageCode(input.locale)
  const upstream = input.upstream ?? fetch
  let response: Response

  try {
    response = await upstream(GOOGLE_TTS_URL, {
      method: 'POST',
      headers: {
        'x-goog-api-key': input.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode },
        audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(GOOGLE_TTS_TIMEOUT_MS),
    })
  } catch {
    throw new AppError(502, 'meeting_tts_unreachable', 'Could not reach Google TTS')
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new AppError(502, 'meeting_tts_failed', `Google TTS failed with HTTP ${response.status}`)
  }

  const payload = (await response.json().catch(() => null)) as { audioContent?: unknown } | null
  const mp3Base64 = typeof payload?.audioContent === 'string' ? payload.audioContent.trim() : ''

  if (!mp3Base64) {
    throw new AppError(502, 'meeting_tts_empty', 'Google TTS returned empty audio')
  }
  const byteLength = Buffer.from(mp3Base64, 'base64').byteLength

  if (byteLength === 0 || byteLength > MEETING_SPEECH_MAX_MP3_BYTES) {
    throw new AppError(502, 'meeting_tts_invalid_size', 'Google TTS audio size out of bounds')
  }

  return {
    text,
    mp3Base64,
    byteLength,
    estimatedDurationMs: estimateMp3DurationMs(byteLength, text.length),
    languageCode,
  }
}

/** Tracks spoken TTS usage on the meeting bot record and emits metering for MEP-834 settlement. */
export async function recordMeetingTtsUsage(input: {
  botId: string
  teamId: string
  userId: string
  keySource: KeySource
  chars: number
  languageCode: string
}): Promise<void> {
  await meetingBots()
    .updateOne({ botId: input.botId }, { $inc: { ttsChars: input.chars, ttsCalls: 1 } })
    .catch(() => undefined)

  await recordUsage({
    requestId: `meeting-tts:${input.botId}:${randomUUID()}`,
    service: 'meetings',
    provider: 'google-tts',
    model: `google-tts:${input.languageCode}`,
    payerUserId: input.userId,
    teamId: input.teamId,
    botId: input.botId,
    keySource: input.keySource,
    units: { characters: input.chars },
    ok: true,
    at: new Date(),
  }).catch(() => undefined)
}
