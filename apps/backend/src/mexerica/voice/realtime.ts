import { AppError } from '@/lib/errors'

import { OPERATOR_TOOLS, operatorInstructions } from './operator'

import type { VoiceProvider } from './capabilities'
import type { Upstream } from './keys'

/** What the person may pick for a live call with one provider. */
export type RealtimeOptions = {
  provider: VoiceProvider
  models: string[]
  /** The newest model the account has. */
  defaultModel: string
  voices: string[]
  defaultVoice: string
}

/** A short credential for one call, made from the person's key; the key itself never leaves. */
export type RealtimeSession = {
  provider: VoiceProvider
  model: string
  voice: string
  /** Only good for opening this one call, for a couple of minutes. */
  secret: string
  expiresAt: string
  transport: 'webrtc'
}

/** How long a call credential may wait to be used; the call itself is limited by the app. */
export const REALTIME_SECRET_SECONDS = 30

const PROVIDER_TIMEOUT_MS = 15_000

/** The voices each provider offers for live calls; the first is the default. */
export const REALTIME_VOICES: Partial<Record<VoiceProvider, readonly string[]>> = {
  openai: ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'],
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/u

/** A model the app picked, in the shape model ids have; the provider still decides if it exists. */
export function realtimeModelText(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !MODEL_ID.test(value)) {
    throw new AppError(422, 'voice_model_unavailable', 'This model is not available for live calls')
  }

  return value
}

export function realtimeVoiceText(provider: VoiceProvider, value: unknown): string {
  const voices = REALTIME_VOICES[provider] ?? []

  if (value === undefined || value === null || value === '') return voices[0] ?? ''
  if (typeof value !== 'string' || !voices.includes(value)) {
    throw new AppError(422, 'voice_voice_unavailable', 'This voice is not available')
  }

  return value
}

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

/** The provider's refusal as one of ours; its own text may echo the key, so it is never read. */
function refusal(status: number): AppError {
  if (status === 401) {
    return new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
  }
  // A working key without access to live voice keeps working for everything else.
  if (status === 403) {
    return new AppError(409, 'voice_no_realtime_model', 'This key has no model for live calls')
  }
  if (status === 429) {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (status === 400 || status === 404) {
    return new AppError(
      422,
      'voice_model_unavailable',
      'This model is not available for live calls',
    )
  }

  return unreachable()
}

/** Reads a body up to `max` bytes; a declared or actual size above it is refused unread. */
async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length') ?? '')

  if ((Number.isFinite(length) && length > max) || !response.body) {
    await response.body?.cancel().catch(() => undefined)
    throw unreachable()
  }
  const body: ReadableStream<Uint8Array> = response.body
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw unreachable()
    })

    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      throw unreachable()
    }
    parts.push(value)
  }

  return Buffer.concat(parts)
}

async function askProvider(
  upstream: Upstream,
  url: string,
  init: RequestInit,
  maxBytes = 1024 * 1024,
): Promise<unknown> {
  let response: Response

  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw refusal(response.status)
  }
  const text = Buffer.from(await readCapped(response, maxBytes)).toString('utf8')

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw unreachable()
  }
}

/** Whether an OpenAI model id is a live (speech to speech) model. */
export const isOpenAIRealtimeModel = (id: string) =>
  id.includes('realtime') && !/transcri|tts|search/u.test(id)

/** The live models of the account, newest first. */
export async function listRealtimeModels(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
): Promise<string[]> {
  if (provider !== 'openai') throw new AppError(404, 'not_found', 'Unknown voice provider')
  const answer = (await askProvider(upstream, 'https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })) as { data?: unknown } | null
  const data = Array.isArray(answer?.data) ? (answer.data as unknown[]) : []
  const models = data
    .map((entry) => entry as { id?: unknown; created?: unknown })
    .filter(
      (entry): entry is { id: string; created?: unknown } =>
        typeof entry.id === 'string' && MODEL_ID.test(entry.id) && isOpenAIRealtimeModel(entry.id),
    )
    .map((entry) => ({
      id: entry.id,
      created: typeof entry.created === 'number' ? entry.created : 0,
    }))

  models.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))

  return [...new Set(models.map((model) => model.id))].slice(0, 50)
}

export async function realtimeOptions(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
): Promise<RealtimeOptions> {
  const models = await listRealtimeModels(provider, key, upstream)
  const voices = [...(REALTIME_VOICES[provider] ?? [])]

  if (models.length === 0) {
    throw new AppError(409, 'voice_no_realtime_model', 'This key has no model for live calls')
  }

  return { provider, models, defaultModel: models[0] ?? '', voices, defaultVoice: voices[0] ?? '' }
}

/**
 * Asks the provider for a short credential for one call, with the operator's instructions and
 * tools set in it. The person's key is used here and nowhere else.
 */
export async function mintRealtimeSession(
  provider: VoiceProvider,
  key: string,
  choice: { model: string; voice: string; language: string },
  upstream: Upstream,
  now: () => Date,
): Promise<RealtimeSession> {
  if (provider !== 'openai') throw new AppError(404, 'not_found', 'Unknown voice provider')
  const answer = (await askProvider(upstream, 'https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      expires_after: { anchor: 'created_at', seconds: REALTIME_SECRET_SECONDS },
      session: {
        type: 'realtime',
        model: choice.model,
        instructions: operatorInstructions(choice.language),
        tools: OPERATOR_TOOLS.map((tool) => ({ type: 'function', ...tool })),
        tool_choice: 'auto',
        audio: {
          input: { turn_detection: { type: 'semantic_vad', interrupt_response: true } },
          output: { voice: choice.voice },
        },
      },
    }),
  })) as { value?: unknown; expires_at?: unknown } | null
  const secret = answer?.value

  if (typeof secret !== 'string' || !secret) throw unreachable()
  const expiresAt =
    typeof answer?.expires_at === 'number'
      ? new Date(answer.expires_at * 1000)
      : new Date(now().getTime() + REALTIME_SECRET_SECONDS * 1000)

  return {
    provider,
    model: choice.model,
    voice: choice.voice,
    secret,
    expiresAt: expiresAt.toISOString(),
    transport: 'webrtc',
  }
}

/** The sentence a voice preview says, in the app's language where we have it. */
export function previewSentence(language: string): string {
  const base = language.toLowerCase().split('-')[0]

  if (base === 'pt')
    return 'Olá! Esta é a minha voz. Posso levar seus pedidos ao bot e ler as respostas para você.'
  if (base === 'es')
    return '¡Hola! Esta es mi voz. Puedo llevar tus pedidos al bot y leerte sus respuestas.'
  if (base === 'fr')
    return 'Bonjour ! Voici ma voix. Je peux transmettre vos demandes au bot et vous lire ses réponses.'
  if (base === 'ja')
    return 'こんにちは。これが私の声です。あなたの依頼をボットに伝えて、返事を読み上げます。'
  if (base === 'ko') return '안녕하세요! 제 목소리예요. 요청을 봇에게 전하고 답변을 읽어 드릴게요.'
  if (base === 'id')
    return 'Halo! Ini suaraku. Aku bisa menyampaikan permintaanmu ke bot dan membacakan jawabannya.'
  if (base === 'th')
    return 'สวัสดี! นี่คือเสียงของฉัน ฉันส่งคำขอของคุณไปยังบอทและอ่านคำตอบให้ฟังได้'
  if (base === 'zh') {
    return /-(tw|hk|mo|hant)\b/u.test(language.toLowerCase())
      ? '你好！這是我的聲音。我可以把你的請求轉給機器人，並為你朗讀回覆。'
      : '你好！这是我的声音。我可以把你的请求转给机器人，并为你朗读回复。'
  }

  return 'Hi! This is my voice. I can take your requests to the Bot and read its answers to you.'
}

/** The most audio a preview may carry: a short sentence is far below it. */
export const PREVIEW_MAX_BYTES = 2 * 1024 * 1024

/**
 * A short sample of a live voice, made with the person's key and handed straight back. The
 * provider's speech model reads it with the same voice; nothing is kept.
 */
export async function previewVoice(
  provider: VoiceProvider,
  key: string,
  voice: string,
  language: string,
  upstream: Upstream,
): Promise<Uint8Array> {
  if (provider !== 'openai') throw new AppError(404, 'not_found', 'Unknown voice provider')
  let response: Response

  try {
    response = await upstream('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: previewSentence(language),
        response_format: 'mp3',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw response.status === 400 || response.status === 404
      ? unreachable()
      : refusal(response.status)
  }
  const audio = await readCapped(response, PREVIEW_MAX_BYTES)

  if (audio.byteLength === 0) throw unreachable()

  return audio
}
