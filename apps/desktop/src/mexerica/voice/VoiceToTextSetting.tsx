import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { dictationAudioText } from './dictation-audio'
import { speechToTextName } from './providers'
import { SettingsRow } from './SettingsCard'
import {
  currentVoiceToTextAccount,
  saveVoiceToText,
  savedVoiceToText,
  usableForDictation,
  voiceToTextLost,
  voiceToTextProvider,
} from './voice-to-text'

import type { VoiceCapabilities } from './contract'
import type { DictationKey } from './dictation-offer'
import type { VoiceToText } from './voice-to-text'

/** Who turns dictation into text: the server's dictation, or a provider the person has a key for. */
export function VoiceToTextSetting({
  userId,
  voice,
  keys,
  label = t('Voice to text'),
}: {
  userId: string
  voice: VoiceCapabilities | null
  keys: DictationKey[] | undefined
  label?: string
}) {
  const [chosen, setChosen] = useState<VoiceToText | null>(() =>
    savedVoiceToText(currentVoiceToTextAccount(userId)),
  )
  const lost = voiceToTextLost(chosen, voice, keys)
  // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
  const shown = lost && chosen ? chosen : (voiceToTextProvider(chosen, voice, keys) ?? 'server')
  const usable = usableForDictation(voice, keys)
  const privacy = voice?.settingsV2 && shown !== 'server' && dictationAudioText(shown)
  const listed = lost && chosen && chosen !== 'server' ? [...usable, chosen] : usable
  const options = [
    { value: 'server', label: t('Standard dictation') },
    ...listed.map((provider) => ({ value: provider, label: speechToTextName(provider) })),
  ]

  return (
    <SettingsRow
      label={label}
      description={
        voice?.settingsV2 && shown !== 'server' && !lost
          ? t('Paid to the provider, with your key')
          : t('The microphone in the message box.')
      }
      control={
        <AppSelect
          size="sm"
          className={voice?.settingsV2 ? 'w-64' : 'w-52'}
          value={shown}
          options={options}
          onValueChange={(value) => {
            saveVoiceToText(currentVoiceToTextAccount(userId), value as VoiceToText)
            setChosen(value as VoiceToText)
          }}
          ariaLabel={label}
        />
      }
    >
      {privacy && <p className="text-[12px] text-tertiary">{privacy}</p>}
      {lost && (
        <p role="status" className="text-[12px] text-error">
          {t('The voice key you chose is not working. Change it in Settings > Voice.')}
        </p>
      )}
    </SettingsRow>
  )
}
