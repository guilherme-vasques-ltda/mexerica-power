import { t } from '../../../i18n'
import { SettingsCard } from '../SettingsCard'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'

/** The listen button under each reply: this computer's own voice works with nothing to set up. */
export function ReadAloudBlock({
  voice,
  keys,
}: {
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
}) {
  return (
    <SettingsCard
      title={t('Bot voice (read aloud)')}
      description={t('The listen button under each reply: the Bot reads what it wrote.')}
    >
      <div className="space-y-2 px-4 py-3">
        <VoiceOptionLines
          standard={{ name: t('This computer’s voice'), tag: t('Free') }}
          providers={voice.tts}
          keys={keys}
        />
      </div>
    </SettingsCard>
  )
}
