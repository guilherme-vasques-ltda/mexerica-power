import type { DictationHints } from './dictation-hints'
import type { Upstream, VoiceKeyStatus } from './keys'
import type { Recording } from './transcription-upload'

export const GATEWAY_VOICE_PROVIDERS = ['openrouter', 'vercel', 'qwen'] as const
export type GatewayVoiceProvider = (typeof GATEWAY_VOICE_PROVIDERS)[number]
export const gatewayVoiceProvider = (value: string): value is GatewayVoiceProvider =>
  GATEWAY_VOICE_PROVIDERS.some((provider) => provider === value)
export type AdapterVoiceProvider =
  GatewayVoiceProvider | 'openai' | 'deepgram' | 'elevenlabs' | 'meta'

type Request = { key: string; model: string; upstream: Upstream; signal: AbortSignal }
type SttModel = {
  model: string
  audioFormats?: readonly string[]
  languages?: readonly string[]
  maxSeconds?: number
}
type TtsModel = {
  model: string
  voices: readonly string[]
  languages?: readonly string[]
  voiceLanguages?: Readonly<Record<string, readonly string[]>>
  maxChars?: number
}

export type VoiceModelAdapter = {
  provider: AdapterVoiceProvider
  checkKey?: (key: string, upstream: Upstream) => Promise<VoiceKeyStatus>
  tts?: {
    models: readonly TtsModel[]
    synthesize: (
      input: Request & { voice: string; text: string },
    ) => Promise<{ body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>; type: string }>
  }
  stt?: {
    models: readonly SttModel[]
    transcribe: (
      input: Request & { audio: Recording; prompt?: string; hints?: DictationHints },
    ) => Promise<{
      text: string
      language?: string | null
      /** The seconds the provider says it billed, kept instead of the length the app sent. */
      seconds?: number
    }>
  }
}
