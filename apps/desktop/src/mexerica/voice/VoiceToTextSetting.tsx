import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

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
import type { DictationKey, SpeechToText } from './dictation-offer'
import type { VoiceToText } from './voice-to-text'

/** Who turns dictation into text: the server's dictation, or a provider the person has a key for. */
export function VoiceToTextSetting({
  userId,
  voice,
  keys,
  label = t('Voice to text'),
  providerNote,
  inline = false,
}: {
  userId: string
  voice: VoiceCapabilities | null
  keys: DictationKey[] | undefined
  label?: string
  providerNote?: (provider: SpeechToText) => string
  inline?: boolean
}) {
  const [chosen, setChosen] = useState<VoiceToText | null>(() =>
    savedVoiceToText(currentVoiceToTextAccount(userId)),
  )
  const lost = voiceToTextLost(chosen, voice, keys)
  // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
  const shown = lost && chosen ? chosen : (voiceToTextProvider(chosen, voice, keys) ?? 'server')
  const usable = usableForDictation(voice, keys)
  const listed = lost && chosen && chosen !== 'server' ? [...usable, chosen] : usable
  const options = [
    { value: 'server', label: t('Standard dictation') },
    ...listed.map((provider) => ({ value: provider, label: speechToTextName(provider) })),
  ]

  const field = (
    <AppSelect
      size={inline ? undefined : 'sm'}
      className={inline ? 'w-full' : 'w-52'}
      value={shown}
      options={options}
      onValueChange={(value) => {
        saveVoiceToText(currentVoiceToTextAccount(userId), value as VoiceToText)
        setChosen(value as VoiceToText)
      }}
      ariaLabel={label}
    />
  )
  const notes = (
    <>
      {lost && (
        <p role="status" className="text-[12px] text-error">
          {t('The voice key you chose is not working. Change it in Settings > Voice.')}
        </p>
      )}
      {!lost && shown !== 'server' && providerNote && (
        <p className="text-[12px] text-secondary">{providerNote(shown)}</p>
      )}
    </>
  )

  return inline ? (
    <div className="space-y-1">
      <div className="flex min-w-0 flex-col gap-1.5 @[420px]:w-[calc((100%-0.75rem)/2)]">
        <span className="text-[13px] font-semibold text-primary">{label}</span>
        {field}
      </div>
      {notes}
    </div>
  ) : (
    <SettingsRow
      label={label}
      description={t('The microphone in the message box.')}
      control={field}
    >
      {notes}
    </SettingsRow>
  )
}
