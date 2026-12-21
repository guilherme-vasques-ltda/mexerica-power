import { BOT_VOICE_IDS_MAX } from './bot-voice-routes'
import { STT_PROVIDERS, voiceCapabilities } from './capabilities'
import { DICTATION_MODEL } from './dictation'
import { canSeal } from './keys'
import { voiceModelCatalog } from './model-catalog'
import { TRANSCRIPTION } from './transcription'
import { voiceReserveOffer } from './voice-reserve'
import { offeredTuning } from './voice-tuning'

import type { VoiceCapabilities } from './capabilities'
import type { VoiceRouteDeps } from './routes'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

export function voiceRouteOffer(
  offered: MexericaVoiceSettings,
  deps: VoiceRouteDeps,
): VoiceCapabilities | undefined {
  const sealed = canSeal(deps.sealer)
  const now = deps.now()
  const base = voiceCapabilities(
    offered,
    sealed ? deps.implemented : { ...deps.implemented, keys: [] },
    now,
  )
  const voice =
    base && sealed && (offered.tts || offered.stt)
      ? {
          ...base,
          modelCatalog: voiceModelCatalog(
            base,
            offered,
            deps.voiceModelAdapters ?? [],
            now,
            deps.implemented.ttsEnds?.openai,
          ),
        }
      : base

  if (!voice?.settingsV2) return voice
  const reserve =
    deps.reservePreferences && deps.reserveCheck && deps.reserveSession
      ? voiceReserveOffer(voice)
      : undefined
  const withReserve = reserve ? { ...voice, reserve } : voice

  if (!voice.botVoice) return withReserve
  const tools = deps.botToolOffer?.()

  return {
    ...withReserve,
    botVoiceAreas: {
      version: 1,
      maxBots: BOT_VOICE_IDS_MAX,
      dictationModels: Object.fromEntries([
        ...STT_PROVIDERS.filter((provider) => voice.stt.includes(provider)).map((provider) => [
          provider,
          TRANSCRIPTION[provider].model,
        ]),
        ...(voice.dictation?.providers ?? []).map((provider) => [
          provider,
          DICTATION_MODEL[provider],
        ]),
      ]),
      ...(tools ? { tools } : {}),
      tuning: offeredTuning(voice.tts, voice.relay?.providers ?? []),
    },
  }
}
