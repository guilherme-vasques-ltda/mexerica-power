import { t } from '../../../i18n'
import { SettingsCard } from '../SettingsCard'
import { VoiceToTextSetting } from '../VoiceToTextSetting'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'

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
  return (
    <SettingsCard
      title={t('Dictation (microphone)')}
      description={t('You speak on the microphone button and the text appears in the message box.')}
    >
      <VoiceToTextSetting
        userId={userId}
        voice={voice}
        keys={keys}
        label={t('Who turns your speech into text')}
      />
      <div className="px-4 py-3">
        <VoiceOptionLines
          standard={{ name: t('Standard dictation'), tag: t('Included') }}
          providers={voice.stt}
          keys={keys}
        />
      </div>
    </SettingsCard>
  )
}
