import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { stopVoiceSample } from './preview-turn'
import { VOICE_PROVIDER_INFO } from './providers'
import { saveReadAloudVoice, savedReadAloudVoice } from './read-aloud'
import { SettingsRow } from './SettingsCard'
import { SpeechVoicePicker } from './SpeechVoicePicker'
import { ProviderVoiceNotice } from './VoiceSample'

import type { VoiceKey, VoiceProvider } from './contract'
import type { ReadAloudVoice } from './read-aloud'

/** Who reads replies aloud on this computer: its own voice, or a provider the person has a key for. */
export function ReadAloudSetting({
  userId,
  providers,
  choices,
  keys,
  label = t('Read aloud'),
  showSample = false,
}: {
  userId: string
  providers: VoiceProvider[]
  /** Providers whose model and voice the server lets the person pick. */
  choices: VoiceProvider[]
  keys: VoiceKey[] | undefined
  label?: string
  showSample?: boolean
}) {
  const [chosen, setChosen] = useState<ReadAloudVoice>(() => savedReadAloudVoice(userId))
  const usable = providers.filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const options = [
    { value: 'device', label: t('This computer’s voice (free)') },
    ...usable.map((provider) => ({ value: provider, label: VOICE_PROVIDER_INFO[provider].name })),
  ]

  const shown = options.some((option) => option.value === chosen) ? chosen : 'device'

  return (
    <SettingsRow
      label={label}
      description={showSample ? undefined : t('The listen button under each reply.')}
      control={
        <AppSelect
          size="sm"
          className="w-64"
          value={shown}
          options={options}
          onValueChange={(value) => {
            if (showSample) stopVoiceSample()
            saveReadAloudVoice(userId, value as ReadAloudVoice)
            setChosen(value as ReadAloudVoice)
          }}
          ariaLabel={label}
        />
      }
    >
      {shown !== 'device' && choices.includes(shown) && (
        <SpeechVoicePicker key={shown} userId={userId} provider={shown} showSample={showSample} />
      )}
      {shown !== 'device' && <ProviderVoiceNotice provider={shown} />}
    </SettingsRow>
  )
}
