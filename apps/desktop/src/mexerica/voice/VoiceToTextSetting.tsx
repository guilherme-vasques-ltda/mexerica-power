import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'

import { VOICE_PROVIDER_INFO } from './providers'
import {
  currentVoiceToTextAccount,
  saveVoiceToText,
  savedVoiceToText,
  voiceToTextLost,
  voiceToTextProvider,
} from './voice-to-text'

import type { VoiceCapabilities, VoiceKey } from './contract'
import type { VoiceToText } from './voice-to-text'

/** Who turns dictation into text: the server's dictation, or a provider the person has a key for. */
export function VoiceToTextSetting({
  userId,
  voice,
  keys,
}: {
  userId: string
  voice: VoiceCapabilities | null
  keys: VoiceKey[] | undefined
}) {
  const [chosen, setChosen] = useState<VoiceToText | null>(() =>
    savedVoiceToText(currentVoiceToTextAccount(userId)),
  )
  const lost = voiceToTextLost(chosen, voice, keys)
  // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
  const shown = lost && chosen ? chosen : (voiceToTextProvider(chosen, voice, keys) ?? 'server')
  const usable = (voice?.stt ?? []).filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const listed = lost && chosen && chosen !== 'server' ? [...usable, chosen] : usable
  const options = [
    { value: 'server', label: t('Standard dictation') },
    ...listed.map((provider) => ({ value: provider, label: VOICE_PROVIDER_INFO[provider].name })),
  ]

  return (
    <div className="mt-8 space-y-2">
      <SubHeader title={t('Voice to text')} />
      <AppSelect
        value={shown}
        options={options}
        onValueChange={(value) => {
          saveVoiceToText(currentVoiceToTextAccount(userId), value as VoiceToText)
          setChosen(value as VoiceToText)
        }}
        ariaLabel={t('Voice to text')}
      />
      {lost && (
        <p role="status" className="text-[12px] text-error">
          {t('The voice key you chose is not working. Change it in Settings > Voice.')}
        </p>
      )}
      <p className="text-[12px] text-tertiary">
        {t(
          'Used by the microphone in the message box. A provider is billed to your key and gets the recording through this server, which keeps nothing.',
        )}
      </p>
    </div>
  )
}
