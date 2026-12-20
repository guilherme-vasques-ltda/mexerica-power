import { useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { reserveError } from './blocks/reserve-editor-helpers'
import { AccountReadReserve } from './blocks/VoiceReserveEditor'
import { stopVoiceSample } from './preview-turn'
import { VOICE_PROVIDER_INFO } from './providers'
import { saveReadAloudVoice, savedReadAloudVoice } from './read-aloud'
import { SettingsRow } from './SettingsCard'
import { SpeechVoicePicker } from './SpeechVoicePicker'
import { clearAccountReserveOnPrimaryChange } from './use-voice-reserve'
import { ProviderVoiceNotice } from './VoiceSample'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'
import type { ReadAloudVoice } from './read-aloud'

/** Who reads replies aloud on this computer: its own voice, or a provider the person has a key for. */
export function ReadAloudSetting({
  userId,
  providers,
  choices,
  keys,
  label = t('Read aloud'),
  showSample = false,
  voice,
}: {
  userId: string
  providers: VoiceProvider[]
  /** Providers whose model and voice the server lets the person pick. */
  choices: VoiceProvider[]
  keys: VoiceKey[] | undefined
  label?: string
  showSample?: boolean
  voice?: VoiceCapabilities
}) {
  const [chosen, setChosen] = useState<ReadAloudVoice>(() => savedReadAloudVoice(userId))
  const [moving, setMoving] = useState(false)
  const changing = useRef(false)
  const usable = providers.filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const options = [
    { value: 'device', label: t('This computer’s voice (free)') },
    ...usable.map((provider) => ({ value: provider, label: VOICE_PROVIDER_INFO[provider].name })),
  ]

  const shown = options.some((option) => option.value === chosen) ? chosen : 'device'
  const choose = (value: string) => {
    if (changing.current || chosen === value) return
    const save = () => {
      if (showSample) stopVoiceSample()
      saveReadAloudVoice(userId, value as ReadAloudVoice)
      setChosen(value as ReadAloudVoice)
    }

    if (!voice?.reserve?.readAloud) return save()
    changing.current = true
    setMoving(true)
    void clearAccountReserveOnPrimaryChange(userId, 'readAloud')
      .then(save)
      .catch(reserveError)
      .finally(() => {
        changing.current = false
        setMoving(false)
      })
  }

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
          onValueChange={choose}
          disabled={moving}
          ariaLabel={label}
        />
      }
    >
      {shown !== 'device' && choices.includes(shown) && (
        <SpeechVoicePicker key={shown} userId={userId} provider={shown} showSample={showSample} />
      )}
      {shown !== 'device' && <ProviderVoiceNotice provider={shown} />}
      {voice?.reserve?.readAloud && (
        <AccountReadReserve userId={userId} voice={voice} primary={shown} usable={usable} />
      )}
    </SettingsRow>
  )
}
