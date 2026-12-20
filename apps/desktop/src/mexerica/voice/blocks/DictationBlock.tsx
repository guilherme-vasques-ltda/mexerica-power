import { t } from '../../../i18n'
import { dictationAudioText } from '../dictation-audio'
import { dictationChoices } from '../dictation-offer'
import { MuseTermsCard } from '../MuseTerms'
import { SettingsCard } from '../SettingsCard'
import { useTranscriptionKeysQuery } from '../use-voice'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities } from '../contract'
import type { DictationKey } from '../dictation-offer'
import type { SavedKey } from '../saved-keys'

export function useDictationKeys(
  userId: string,
  voice: VoiceCapabilities,
  keys: DictationKey[] | undefined,
) {
  // Deepgram dictates with the key saved once for transcription, read from that vault.
  const saved = useTranscriptionKeysQuery(
    userId,
    Boolean(voice.dictation?.providers.includes('deepgram')),
  ).data
  const deepgram = (saved ?? []).filter(
    (key): key is SavedKey<'deepgram'> => key.provider === 'deepgram',
  )
  return keys && [...keys, ...deepgram]
}

export function DictationBlock({
  userId,
  voice,
  keys,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: DictationKey[] | undefined
}) {
  const offered = voice.dictation?.providers ?? []

  return (
    <SettingsCard
      title={t('Dictation (microphone)')}
      description={t('You speak on the microphone button and the text appears in the message box.')}
    >
      <div className="px-4 py-3">
        <VoiceOptionLines
          standard={{ name: t('Standard dictation'), tag: t('Included') }}
          providers={dictationChoices(voice)}
          keys={keys}
          note={dictationAudioText}
        />
      </div>
      {offered.includes('meta') && <MuseTermsCard userId={userId} />}
    </SettingsCard>
  )
}
