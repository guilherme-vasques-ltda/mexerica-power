import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { keysOnlyToRemove } from './contract'
import { ReadAloudSetting } from './ReadAloudSetting'
import { useSavedVoiceKeys, useVoiceCapabilities, useVoiceKeys } from './use-voice'
import { SavedVoiceKeys, VoiceKeys } from './VoiceKeys'

const minutes = (seconds: number) => Math.max(1, Math.floor(seconds / 60))

export function VoiceSettingsSection({ userId }: { userId: string }) {
  const voice = useVoiceCapabilities(userId)
  const keys = useVoiceKeys(userId, Boolean(voice?.keys.length))
  const saved = keysOnlyToRemove(voice, useSavedVoiceKeys(userId, !voice?.keys.length))

  if (!voice) {
    return <SavedVoiceKeys userId={userId} keys={saved} />
  }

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
      {voice.insecureServer && (
        <p className="mt-2 text-[12px] text-secondary">
          {t(
            'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.',
          )}
        </p>
      )}
      <ReadAloudSetting userId={userId} providers={voice.tts} keys={keys} />
      <VoiceKeys userId={userId} providers={voice.keys} />
      <SavedVoiceKeys userId={userId} keys={saved} />
    </div>
  )
}
