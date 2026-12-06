import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { parseEvent } from '../../live-sample'
import { providerFailed, providerSocketError, socketText } from '../../provider-socket'

import type { UpstreamEvent } from './types'

const MAX_MESSAGE_CHARS = 4_000_000

export type GeminiSetupChoice = {
  model: string
  voice: string
  languageCode?: string
  /** Fixed server text only; never the person's, the Bot's or the chat's words. */
  instruction?: string
}

export type ServerMessage = {
  /** Set by us for a frame past the size cap; never sent by the provider. */
  oversized?: true
  setupComplete?: unknown
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: unknown } }[] }
    inputTranscription?: { text?: unknown }
    outputTranscription?: { text?: unknown }
    interrupted?: unknown
    turnComplete?: unknown
  }
  usageMetadata?: { totalTokenCount?: unknown }
  goAway?: unknown
}

/**
 * The one `setup` a session sends: audio out, both transcripts and context compression. Never
 * `sessionResumption`, which has the provider keep the conversation, audio included.
 */
export function setupMessage(choice: GeminiSetupChoice) {
  return {
    setup: {
      model: `models/${choice.model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: choice.voice } },
          ...(choice.languageCode ? { languageCode: choice.languageCode } : {}),
        },
      },
      ...(choice.instruction
        ? { systemInstruction: { parts: [{ text: choice.instruction }] } }
        : {}),
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
    },
  }
}

/**
 * The provider's close as one of ours. Its reason text may echo the request, so it is only
 * matched for a kind and never passed on.
 */
export function geminiCloseError(code: unknown, reason: unknown): AppError {
  const text = typeof reason === 'string' ? reason : ''

  if (/quota|RESOURCE_EXHAUSTED|rate limit/i.test(text)) {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (/models\/\S+ is not found|not supported for bidiGenerateContent/i.test(text)) {
    return new AppError(
      422,
      'voice_model_unavailable',
      'This model is not available for live calls',
    )
  }
  if (code === 1008 || /API key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(text)) {
    return providerSocketError({ error: { code: 'invalid_api_key' } })
  }

  return providerFailed()
}

/** A provider frame as JSON; `null` when it is not one, `oversized` past the size cap. */
export function parseServerMessage(data: unknown): ServerMessage | null {
  const text = socketText(data)

  if (text === undefined) return null
  if (text.length > MAX_MESSAGE_CHARS) return { oversized: true }

  return parseEvent(text) ?? null
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== ''

function contentEvents(content: ServerMessage['serverContent']): UpstreamEvent[] {
  const events: UpstreamEvent[] = (content?.modelTurn?.parts ?? [])
    .map((part) => part.inlineData?.data)
    .filter(nonEmpty)
    .map((data) => ({ type: 'audio', pcm: Uint8Array.from(Buffer.from(data, 'base64')) }))
  const heard = content?.inputTranscription?.text
  const said = content?.outputTranscription?.text

  if (nonEmpty(heard)) {
    events.push({ type: 'transcript', speaker: 'person', text: redactSecretsSync(heard) })
  }
  if (nonEmpty(said)) {
    events.push({ type: 'transcript', speaker: 'operator', text: redactSecretsSync(said) })
  }
  if (content?.interrupted === true) events.push({ type: 'interrupted' })
  if (content?.turnComplete === true) events.push({ type: 'turn_end' })

  return events
}

/** Every neutral event one provider message carries, in order; transcripts already redacted. */
export function eventsOf(message: ServerMessage): UpstreamEvent[] {
  const events = contentEvents(message.serverContent)
  const total = message.usageMetadata?.totalTokenCount

  if (typeof total === 'number') events.push({ type: 'usage', totalTokens: total })

  return events
}

/** Seconds before the provider ends the connection, from `goAway.timeLeft` ("12.5s"), 0 to 60. */
export function goAwaySeconds(goAway: unknown): number {
  const left = (goAway as { timeLeft?: unknown } | null)?.timeLeft
  const seconds = typeof left === 'string' ? Number(/^(\d+(?:\.\d+)?)s$/u.exec(left)?.[1]) : NaN

  return Number.isFinite(seconds) ? Math.min(60, Math.floor(seconds)) : 0
}

/** A fixed server sentence for the model to say, as a turn of its own. */
export const spokenTurn = (text: string) => ({
  clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true },
})
