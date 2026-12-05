import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'

import { VOICE_PROVIDER_INFO } from './providers'
import { saveReadAloudVoice, savedReadAloudVoice } from './read-aloud'

import type { VoiceKey, VoiceProvider } from './contract'
import type { ReadAloudVoice } from './read-aloud'

/** Who reads replies aloud on this computer: its own voice, or a provider the person has a key for. */
export function ReadAloudSetting({
  userId,
  providers,
  keys,
}: {
  userId: string
  providers: VoiceProvider[]
  keys: VoiceKey[] | undefined
}) {
  const [chosen, setChosen] = useState<ReadAloudVoice>(() => savedReadAloudVoice(userId))
  const usable = providers.filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const options = [
    { value: 'device', label: t('This computer’s voice (free)') },
    ...usable.map((provider) => ({ value: provider, label: VOICE_PROVIDER_INFO[provider].name })),
  ]

  return (
    <div className="mt-8 space-y-2">
      <SubHeader title={t('Read aloud')} />
      <AppSelect
        value={options.some((option) => option.value === chosen) ? chosen : 'device'}
        options={options}
        onValueChange={(value) => {
          saveReadAloudVoice(userId, value as ReadAloudVoice)
          setChosen(value as ReadAloudVoice)
        }}
        ariaLabel={t('Read aloud')}
      />
      <p className="text-[12px] text-tertiary">
        {t(
          'Used by the listen button under each reply. A provider voice is billed to your key; the computer’s voice is free and stays on this computer.',
        )}
      </p>
    </div>
  )
}
