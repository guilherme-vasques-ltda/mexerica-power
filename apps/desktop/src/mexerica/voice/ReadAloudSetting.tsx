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
import { useModelSelection } from './use-model-selection'
import { useTranscriptionKeysQuery } from './use-voice'
import { clearAccountReserveOnPrimaryChange } from './use-voice-reserve'
import { VoiceModelSettings } from './VoiceModelSettings'
import { ProviderVoiceNotice } from './VoiceSample'
import { currentVoiceToTextAccount } from './voice-to-text'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'
import type { ReadAloudVoice } from './read-aloud'
import type { SavedKey } from './saved-keys'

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
  const explicit = useModelSelection(currentVoiceToTextAccount(userId), 'tts')
  const deepgram = useTranscriptionKeysQuery(
    userId,
    Boolean(voice?.modelCatalog?.tts.some((entry) => entry.provider === 'deepgram')),
  ).data?.filter((key): key is SavedKey<'deepgram'> => key.provider === 'deepgram')
  const usable = providers.filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const options = [
    { value: 'device', label: t('This computer’s voice (free)') },
    ...usable.map((provider) => ({ value: provider, label: VOICE_PROVIDER_INFO[provider].name })),
  ]

  if (voice?.modelCatalog || explicit)
    return (
      <div className="px-4 py-3">
        <VoiceModelSettings
          userId={userId}
          area="tts"
          voice={voice}
          keys={keys || deepgram?.length ? [...(keys ?? []), ...(deepgram ?? [])] : undefined}
          legacyProvider={chosen === 'device' ? undefined : chosen}
          standard={t('This computer’s voice (free)')}
          selectLegacy={(provider) => {
            const next = providers.find((entry) => entry === provider) ?? 'device'

            saveReadAloudVoice(userId, next)
            setChosen(next)
          }}
          legacyDetails={
            voice?.reserve?.readAloud && (
              <AccountReadReserve userId={userId} voice={voice} primary={chosen} usable={usable} />
            )
          }
          showSample={showSample}
        />
      </div>
    )

  const lost = chosen !== 'device' && !usable.includes(chosen)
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
          value={chosen}
          options={[
            ...options,
            ...(lost
              ? [{ value: chosen, label: VOICE_PROVIDER_INFO[chosen].name, disabled: true }]
              : []),
          ]}
          onValueChange={choose}
          disabled={moving}
          ariaLabel={label}
        />
      }
    >
      {lost && (
        <p role="status" className="text-[12px] text-warning">
          {!providers.includes(chosen)
            ? t('The provider you picked is not offered on this server. Pick another one.')
            : keys === undefined
              ? t('Loading your saved keys…')
              : t('The voice key you chose is not working. Change it in Settings > Voice.')}
        </p>
      )}
      {chosen !== 'device' && !lost && choices.includes(chosen) && (
        <SpeechVoicePicker key={chosen} userId={userId} provider={chosen} showSample={showSample} />
      )}
      {chosen !== 'device' && !lost && <ProviderVoiceNotice provider={chosen} />}
      {voice?.reserve?.readAloud && (
        <AccountReadReserve
          userId={userId}
          voice={voice}
          primary={lost ? 'device' : chosen}
          usable={usable}
        />
      )}
    </SettingsRow>
  )
}
