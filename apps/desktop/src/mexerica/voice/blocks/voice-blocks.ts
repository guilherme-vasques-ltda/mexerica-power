import { t } from '../../../i18n/index.ts'
import { dictationChoices } from '../dictation-offer.ts'
import { savedLiveCallPicks } from '../realtime-contract.ts'
import { savedVoiceEngine, shownVoiceEngine } from '../voice-engine.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from '../contract.ts'

/** The blocks a provider's key serves on this server. */
export function keyUses(voice: VoiceCapabilities, provider: VoiceProvider): string[] {
  return [
    dictationChoices(voice).includes(provider) && t('Dictation'),
    voice.tts.includes(provider) && t('Bot voice'),
    voice.relay?.providers.includes(provider) && t('Live conversation'),
    voice.audioTools?.services.includes(provider) && t('Audio tools for Bots'),
  ].filter((use): use is string => Boolean(use))
}

/**
 * The provider shown for calls: the one the call button uses while the server still carries it,
 * else the one picked as the engine on the earlier screen, else the first with a working key.
 */
export function shownLiveCallProvider(
  offered: VoiceProvider[],
  userId: string,
  keys: VoiceKey[] | undefined,
): VoiceProvider | undefined {
  return shownVoiceEngine(
    offered,
    savedLiveCallPicks(userId).provider ?? null,
    keys,
    savedVoiceEngine(userId) ?? undefined,
  )
}

type Speech = Pick<SpeechSynthesis, 'getVoices' | 'addEventListener' | 'removeEventListener'>

/**
 * How many voices this computer has, read from the system: null until it answers. Chromium fills
 * the list a moment after start, so an empty list counts as "none installed" only after a second.
 */
export function deviceVoiceStore(speech: Speech | undefined, wait = 1000) {
  let settled = false

  return {
    subscribe: (changed: () => void) => {
      const timer = setTimeout(() => {
        settled = true
        changed()
      }, wait)

      speech?.addEventListener('voiceschanged', changed)

      return () => {
        clearTimeout(timer)
        speech?.removeEventListener('voiceschanged', changed)
      }
    },
    count: (): number | null => {
      const count = speech?.getVoices().length ?? 0

      return count > 0 || settled || !speech ? count : null
    },
  }
}
