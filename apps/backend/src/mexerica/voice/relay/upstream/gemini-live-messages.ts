import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { parseEvent } from '../../live-sample'
import { providerFailed, providerSocketError, socketText } from '../../provider-socket'
import { PLACE_FUNCTION, placeWords } from '../place-automation'

import type { PlaceWords } from '../place-automation'
import type { HandOver } from '../router'
import type { UpstreamEvent } from './types'

const MAX_MESSAGE_CHARS = 4_000_000

export type GeminiSetupChoice = {
  model: string
  voice: string
  languageCode?: string
  /** Fixed server text only; never the person's, the Bot's or the chat's words. */
  instruction?: string
  /** Declares the two functions that hand a request to the server, for a call that reaches the Bot. */
  functions?: boolean
  /** Declares the one for an automation by place too. */
  places?: boolean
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
  toolCall?: { functionCalls?: { id?: unknown; name?: unknown; args?: unknown }[] }
}

/**
 * The functions a Gemini call that reaches the Bot may call. Neither takes an argument: the server
 * reads the request from what the person said, never from what the voice model writes, and no
 * function answers an approval or ends the call. Only an automation by place takes arguments
 * (place-automation.ts): they count while made of the person's words, and are read back whole.
 */
export const GEMINI_ACTIONS = { ask_bot: 'send', bot_status: 'status' } as const

const FUNCTIONS = [
  {
    name: 'ask_bot',
    description:
      "Hands what the person just asked or requested to their Bot, which answers with the conversation and its tools. The server takes the person's own words; it approves nothing.",
  },
  {
    name: 'bot_status',
    description: 'Reads whether the Bot is working and whether a request waits in the app.',
  },
]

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
      ...(choice.functions
        ? {
            tools: [
              { functionDeclarations: choice.places ? [...FUNCTIONS, PLACE_FUNCTION] : FUNCTIONS },
            ],
          }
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

/** A place request as a transcript is kept, or nothing when it is not whole. */
function redactedPlace(args: unknown): PlaceWords | undefined {
  const words = placeWords(args)

  return (
    words && {
      ...words,
      place: redactSecretsSync(words.place),
      task: redactSecretsSync(words.task),
    }
  )
}

/** Every neutral event one provider message carries, in order; transcripts already redacted. */
export function eventsOf(message: ServerMessage): UpstreamEvent[] {
  const events = contentEvents(message.serverContent)
  const total = message.usageMetadata?.totalTokenCount

  if (typeof total === 'number') events.push({ type: 'usage', totalTokens: total })
  for (const call of message.toolCall?.functionCalls ?? []) {
    // A place request that is not whole goes to the Bot, as said.
    const action: HandOver | undefined =
      call.name === PLACE_FUNCTION.name
        ? (redactedPlace(call.args) ?? 'send')
        : GEMINI_ACTIONS[call.name as keyof typeof GEMINI_ACTIONS]

    if (nonEmpty(call.id) && action)
      events.push({ type: 'delegation', id: call.id, client: true, action })
  }

  return events
}

/** Seconds before the provider ends the connection, from `goAway.timeLeft` ("12.5s"), 0 to 60. */
export function goAwaySeconds(goAway: unknown): number {
  const left = (goAway as { timeLeft?: unknown } | null)?.timeLeft
  const seconds = typeof left === 'string' ? Number(/^(\d+(?:\.\d+)?)s$/u.exec(left)?.[1]) : NaN

  return Number.isFinite(seconds) ? Math.min(60, Math.floor(seconds)) : 0
}

/** A note for the model, as a turn of its own: said now, or only kept in mind. */
export const spokenTurn = (text: string, said = true) => ({
  clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: said },
})

/** The server's answer to a function the model called: a fixed note, never a result to act on. */
export const functionAnswer = (id: string, name: string, text: string) => ({
  toolResponse: { functionResponses: [{ id, name, response: { result: text } }] },
})
