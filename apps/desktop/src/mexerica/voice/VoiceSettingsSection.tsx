import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { keysOnlyToRemove } from './contract'
import { LiveCallSetting } from './LiveCallSetting'
import { ReadAloudSetting } from './ReadAloudSetting'
import { TranscriptionSettings } from './TranscriptionSettings'
import { useSavedVoiceKeys, useVoiceCapabilities, useVoiceKeys } from './use-voice'
import { SavedVoiceKeys, VoiceKeys } from './VoiceKeys'
import { currentVoiceToTextAccount, pickedVoiceProvider, savedVoiceToText } from './voice-to-text'
import { VoiceToTextSetting } from './VoiceToTextSetting'

const minutes = (seconds: number) => Math.max(1, Math.floor(seconds / 60))

export function VoiceSettingsSection({ userId }: { userId: string }) {
  const voice = useVoiceCapabilities(userId)
  const keys = useVoiceKeys(userId, Boolean(voice?.keys.length))
  const saved = useSavedVoiceKeys(userId, !voice?.keys.length)
  const removable = (
    <SavedVoiceKeys
      userId={userId}
      keys={keysOnlyToRemove(voice, saved.keys)}
      offline={!voice?.keys.length && saved.offline}
      onRetry={saved.retry}
    />
  )

  const picked = savedVoiceToText(currentVoiceToTextAccount(userId))
  // A provider picked earlier keeps the choice reachable, so the person can go back to standard
  // dictation even where the server no longer offers voice to text.
  const pickedProvider = pickedVoiceProvider(picked)

  if (!voice)
    return pickedProvider ? (
      <div>
        <VoiceToTextSetting userId={userId} voice={null} keys={undefined} />
        {removable}
        <TranscriptionSettings userId={userId} />
      </div>
    ) : (
      <div>
        {removable}
        <TranscriptionSettings userId={userId} />
      </div>
    )

  return (
    <div>
      <SectionHeader
        title={t('Voice')}
        description={t(
          'Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.',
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
      <LiveCallSetting userId={userId} voice={voice} keys={keys} />
      {voice.tts.length > 0 && (
        <ReadAloudSetting
          userId={userId}
          providers={voice.tts}
          choices={voice.speechVoices}
          keys={keys}
        />
      )}
      {(voice.stt.length > 0 || pickedProvider) && (
        <VoiceToTextSetting userId={userId} voice={voice} keys={keys} />
      )}
      <VoiceKeys userId={userId} providers={voice.keys} />
      {removable}
      <TranscriptionSettings userId={userId} />
    </div>
  )
}
