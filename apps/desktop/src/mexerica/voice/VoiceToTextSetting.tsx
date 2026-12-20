import { useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { DictationReserveEditor } from './blocks/DictationReserveEditor'
import { reserveError } from './blocks/reserve-editor-helpers'
import { speechToTextName } from './providers'
import { SettingsRow } from './SettingsCard'
import { speechModelLabel } from './speech-voices'
import { clearAccountReserveOnPrimaryChange } from './use-voice-reserve'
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
  const [moving, setMoving] = useState(false)
  const changing = useRef(false)
  const lost = voiceToTextLost(chosen, voice, keys)
  // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
  const shown = lost && chosen ? chosen : (voiceToTextProvider(chosen, voice, keys) ?? 'server')
  const usable = usableForDictation(voice, keys)
  const listed = lost && chosen && chosen !== 'server' ? [...usable, chosen] : usable
  const options = [
    { value: 'server', label: t('Standard dictation') },
    ...listed.map((provider) => ({ value: provider, label: speechToTextName(provider) })),
  ]
  const choose = (value: string) => {
    if (changing.current || chosen === value) return
    const save = () => {
      saveVoiceToText(currentVoiceToTextAccount(userId), value as VoiceToText)
      setChosen(value as VoiceToText)
    }

    if (!voice?.reserve?.dictation) return save()
    changing.current = true
    setMoving(true)
    void clearAccountReserveOnPrimaryChange(userId, 'dictation')
      .then(save)
      .catch(reserveError)
      .finally(() => {
        changing.current = false
        setMoving(false)
      })
  }

  const field = (
    <AppSelect
      size={inline ? undefined : 'sm'}
      className={inline ? 'w-full' : 'w-52'}
      value={shown}
      options={options}
      onValueChange={choose}
      disabled={moving}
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
  const reserve = voice?.reserve?.dictation && (
    <DictationReserveEditor
      key={shown}
      userId={userId}
      voice={voice}
      primary={shown}
      usable={usable}
    />
  )

  const model = voice?.botVoiceAreas?.dictationModels?.[shown]

  return inline ? (
    <div className="space-y-1">
      <div className="grid gap-3 @[420px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-primary">{label}</span>
          {field}
        </div>
        {model && <DictationDetail label={t('Model')} value={speechModelLabel(model)} />}
        {reserve}
        {model && <DictationDetail label={t('Language')} value={t('Automatic')} />}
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
      {reserve}
    </SettingsRow>
  )
}

function DictationDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-primary">{label}</span>
      <p className="flex min-h-9 items-center rounded-lg border border-line-control px-3 text-[14px] text-primary break-all">
        {value}
      </p>
    </div>
  )
}
