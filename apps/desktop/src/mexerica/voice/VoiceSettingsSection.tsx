import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { useVoiceCapabilities } from './use-voice'
import { VoiceKeys } from './VoiceKeys'

const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60))

export function VoiceSettingsSection({ userId }: { userId: string }) {
  const voice = useVoiceCapabilities(userId)

  if (!voice) return null

  return (
    <div>
      <SectionHeader
        title={t('Voice')}
        description={t(
          'Talk with your Bots and hear their replies. Audio goes straight from this device to the voice provider and is never stored by Mexerica; only the text joins the conversation.',
        )}
      />
      <p className="text-[12px] text-tertiary">
        {t('Calls end after {minutes} min, or after {seconds} s of silence.', {
          minutes: minutes(voice.limits.maxCallSeconds),
          seconds: voice.limits.silenceSeconds,
        })}
      </p>
      <VoiceKeys userId={userId} providers={voice.keys} />
    </div>
  )
}
