import { useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { DictationReserveEditor } from './blocks/DictationReserveEditor'
import { reserveError } from './blocks/reserve-editor-helpers'
import { dictationChoices } from './dictation-offer'
import { speechToTextName } from './providers'
import { SettingsRow } from './SettingsCard'
import { speechModelLabel } from './speech-voices'
import { useModelSelection } from './use-model-selection'
import { clearAccountReserveOnPrimaryChange } from './use-voice-reserve'
import { VoiceModelSettings } from './VoiceModelSettings'
import {
  currentVoiceToTextAccount,
  saveVoiceToText,
  savedVoiceToText,
  usableForDictation,
  voiceToTextLost,
  voiceToTextProvider,
} from './voice-to-text'

import type { VoiceCapabilities } from './contract'
import type { VoiceModelProvider } from '../../../shared/mexerica/voice/model-catalog'
import type { ModelKey } from './model-selection'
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
  keys: ModelKey[] | undefined
  label?: string
  providerNote?: (provider: VoiceModelProvider) => string
  inline?: boolean
}) {
  const [chosen, setChosen] = useState<VoiceToText | null>(() =>
    savedVoiceToText(currentVoiceToTextAccount(userId)),
  )
  const [moving, setMoving] = useState(false)
  const changing = useRef(false)
  const account = currentVoiceToTextAccount(userId)
  const explicit = useModelSelection(account, 'stt')
  const lost = voiceToTextLost(chosen, voice, keys)
  // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
  const shown = lost && chosen ? chosen : (voiceToTextProvider(chosen, voice, keys) ?? 'server')
  const usable = usableForDictation(voice, keys)
  const listed = [
    ...new Set([
      ...dictationChoices(voice),
      ...(lost && chosen !== 'server' && chosen ? [chosen] : []),
    ]),
  ]
  const options = [
    { value: 'server', label: t('Standard dictation') },
    ...listed.map((provider) => {
      const key = keys?.find((key) => key.provider === provider)
      const isUsable = usable.includes(provider)
      const name = speechToTextName(provider)

      return {
        value: provider,
        label: isUsable ? name : `${name} · ${key ? t('Reconnect needed') : t('Needs connecting')}`,
        disabled:
          !isUsable && (provider !== 'meta' || !voice?.dictation?.providers.includes('meta')),
      }
    }),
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
          {chosen && chosen !== 'server' && !dictationChoices(voice).includes(chosen)
            ? t('The provider you picked is not offered on this server. Pick another one.')
            : keys === undefined
              ? t('Loading your saved keys…')
              : t('The voice key you chose is not working. Change it in Settings > Voice.')}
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

  const model =
    voice?.modelCatalog?.dictationModels?.[shown] ?? voice?.botVoiceAreas?.dictationModels?.[shown]
  const modelDetail = lost ? undefined : model ? speechModelLabel(model) : t('Not reported')

  if (voice?.modelCatalog || explicit)
    return (
      <div className={inline ? undefined : 'px-4 py-3'}>
        <VoiceModelSettings
          userId={userId}
          area="stt"
          voice={voice}
          keys={keys}
          legacyProvider={shown === 'server' ? undefined : shown}
          legacyModel={model}
          standard={t('Standard dictation')}
          selectLegacy={(provider) => {
            const next = usable.find((entry) => entry === provider) ?? 'server'

            saveVoiceToText(account, next)
            setChosen(next)
          }}
          legacyDetails={
            <>
              {shown === 'server' && modelDetail && (
                <DictationDetail label={t('Model')} value={modelDetail} />
              )}
              {reserve}
            </>
          }
          providerNote={providerNote}
        />
      </div>
    )

  return inline ? (
    <div className="space-y-1">
      <div className="grid gap-3 @[420px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-primary">{label}</span>
          {field}
        </div>
        {modelDetail && <DictationDetail label={t('Model')} value={modelDetail} />}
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
      {modelDetail && <DictationDetail label={t('Model')} value={modelDetail} />}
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
