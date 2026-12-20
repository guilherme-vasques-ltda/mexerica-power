import { t } from '../../../i18n'
import { dictationAudioText } from '../dictation-audio'
import { dictationChoices } from '../dictation-offer'
import { MuseTermsCard } from '../MuseTerms'
import { SettingsCard } from '../SettingsCard'
import { useTranscriptionKeysQuery } from '../use-voice'
import { VoiceToTextSetting } from '../VoiceToTextSetting'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { DictationKey } from '../dictation-offer'
import type { SavedKey } from '../saved-keys'

/** The microphone in the message box: standard dictation works with nothing to set up. */
export function DictationBlock({
  userId,
  voice,
  keys,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
}) {
  const offered = voice.dictation?.providers ?? []
  // Deepgram dictates with the key saved once for transcription, read from that vault.
  const saved = useTranscriptionKeysQuery(userId, offered.includes('deepgram')).data
  const deepgram = (saved ?? []).filter(
    (key): key is SavedKey<'deepgram'> => key.provider === 'deepgram',
  )
  const all: DictationKey[] | undefined = keys && [...keys, ...deepgram]

  return (
    <SettingsCard
      title={t('Dictation (microphone)')}
      description={t('You speak on the microphone button and the text appears in the message box.')}
    >
      <VoiceToTextSetting
        userId={userId}
        voice={voice}
        keys={all}
        label={t('Who turns your speech into text')}
      />
      <div className="px-4 py-3">
        <VoiceOptionLines
          standard={{ name: t('Standard dictation'), tag: t('Included') }}
          providers={dictationChoices(voice)}
          keys={all}
          note={dictationAudioText}
        />
      </div>
      {offered.includes('meta') && <MuseTermsCard userId={userId} />}
    </SettingsCard>
  )
}
