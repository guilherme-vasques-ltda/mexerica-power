import { t } from '../../../i18n'
import { ReadAloudSetting } from '../ReadAloudSetting'
import { SettingsCard } from '../SettingsCard'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'

/** The listen button under each reply: this computer's own voice works with nothing to set up. */
export function ReadAloudBlock({
  userId,
  voice,
  keys,
  deviceVoices,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  deviceVoices: number | null
}) {
  return (
    <SettingsCard
      title={t('Bot voice (read aloud)')}
      description={t('The listen button under each reply: the Bot reads what it wrote.')}
    >
      <ReadAloudSetting
        userId={userId}
        providers={voice.tts}
        choices={voice.speechVoices}
        keys={keys}
        label={t('Reading voice')}
      />
      <div className="space-y-2 px-4 py-3">
        <VoiceOptionLines
          standard={{ name: t('This computer’s voice'), tag: t('Free') }}
          providers={voice.tts}
          keys={keys}
        />
        {deviceVoices === 0 && (
          <p role="status" className="text-[12px] text-warning">
            {t(
              'This computer has no voice installed, so the listen button stays silent. Install a voice in the system settings to hear the replies.',
            )}
          </p>
        )}
      </div>
    </SettingsCard>
  )
}
