import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { meterVoiceUse } from '@/mexerica/metering/sources'
import { turnOffOutsideCheck } from '@/mexerica/outside-check/store'
import { sessionIsLive } from '@/mexerica/session-tunnels'
import { transcriptionCapabilities } from '@/mexerica/transcription/capabilities'

import { mongoAudioToolsStore } from './audio-tools/store'
import { ownedBot } from './bot-voice-routes'
import { mongoBotVoiceStore } from './bot-voice-store'
import { VOICE_IMPLEMENTED } from './capabilities'
import { savedConsent } from './consent'
import { mongoVoiceCostDeps } from './cost/cap'
import { voiceModelAdapters } from './external-audio'
import { accountDeletionPending, deleteAllVoiceKeys, mongoVoiceKeyStore } from './key-store'
import { canSeal } from './keys'
import { openProviderSocket } from './provider-socket'
import { mongoReservePreferences } from './reserve-preferences'
import { mongoSpeechChoiceStore } from './speech-voices'
import { preflightReserve } from './voice-reserve'

import type { VoiceRouteDeps } from './routes'

export const defaultDeps = (): VoiceRouteDeps => ({
  store: mongoVoiceKeyStore(),
  choices: mongoSpeechChoiceStore(),
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  upstream: fetch,
  openProviderSocket,
  now: () => new Date(),
  consented: savedConsent,
  implemented: VOICE_IMPLEMENTED,
  voiceModelAdapters,
  deletionPending: accountDeletionPending,
  removeAll: deleteAllVoiceKeys,
  beforeKeyRemoval: async (userId, provider) => {
    if (provider === 'google') await turnOffOutsideCheck(userId)
  },
  bots: mongoBotVoiceStore(),
  ownedBot,
  audioTools: mongoAudioToolsStore(),
  botStorage: () => config.mexericaBotStorage.enabled,
  cost: mongoVoiceCostDeps(),
  meterVoice: meterVoiceUse,
  reservePreferences: mongoReservePreferences(),
  reserveCheck: preflightReserve(),
  reserveSession: sessionIsLive,
  botToolOffer: () => {
    const { transcription, translation } = transcriptionCapabilities(
      config.mexericaTranscription,
      canSeal({ seal: encryptLinearSecret, open: decryptLinearSecret }),
    )

    return transcription?.botTools ? { translation: Boolean(translation) } : undefined
  },
})
