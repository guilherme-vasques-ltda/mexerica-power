import { BOT_VOICE_IDS_MAX } from './bot-voice-routes'
import { voiceCapabilities } from './capabilities'
import { canSeal } from './keys'
import { voiceReserveOffer } from './voice-reserve'
import { offeredTuning } from './voice-tuning'

import type { VoiceCapabilities } from './capabilities'
import type { VoiceRouteDeps } from './routes'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

export function voiceRouteOffer(
  offered: MexericaVoiceSettings,
  deps: VoiceRouteDeps,
): VoiceCapabilities | undefined {
  const voice = voiceCapabilities(
    offered,
    canSeal(deps.sealer) ? deps.implemented : { ...deps.implemented, keys: [] },
    deps.now(),
  )

  if (!voice) return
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
      ...(tools ? { tools } : {}),
      tuning: offeredTuning(voice.tts, voice.relay?.providers ?? []),
    },
  }
}
