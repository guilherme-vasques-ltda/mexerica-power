import { t } from '../../../i18n'
import { dictationAudioText } from '../dictation-audio'
import { dictationChoices } from '../dictation-offer'
import { MuseTermsCard } from '../MuseTerms'
import { SettingsCard } from '../SettingsCard'
import { useTranscriptionKeysQuery } from '../use-voice'
import { VoiceToTextSetting } from '../VoiceToTextSetting'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { DictationKey } from '../dictation-offer'
import type { SavedKey } from '../saved-keys'

/** The microphone in the message box: standard dictation works with nothing to set up. */
export function DictationBlock({
  userId,
  voice,
  keys,
  scoped = false,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  scoped?: boolean
}) {
  const offered = voice.dictation?.providers ?? []
  // Deepgram dictates with the key saved once for transcription, read from that vault.
  const saved = useTranscriptionKeysQuery(userId, offered.includes('deepgram')).data
  const deepgram = (saved ?? []).filter(
    (key): key is SavedKey<'deepgram'> => key.provider === 'deepgram',
  )
  const all: DictationKey[] | undefined = keys && [...keys, ...deepgram]

  const content = (
    <>
      <VoiceToTextSetting
        userId={userId}
        voice={voice}
        keys={all}
        label={scoped ? t('Service') : t('Who turns your speech into text')}
        inline={scoped}
        providerNote={(provider) =>
          dictationAudioText(provider) ??
          t(
            'Used by the microphone in the message box. A provider is billed to your key and gets the recording through this server, which keeps nothing.',
          )
        }
      />
      <div className={scoped ? 'py-2' : 'px-4 py-3'}>
        <VoiceOptionLines
          standard={{ name: t('Standard dictation'), tag: t('Included') }}
          providers={dictationChoices(voice)}
          keys={all}
          note={dictationAudioText}
        />
      </div>
      {offered.includes('meta') && <MuseTermsCard userId={userId} />}
    </>
  )

  if (scoped)
    return (
      <section className="mt-5 space-y-3 border-t border-line-control py-4">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-primary">
          <Mic aria-hidden className="size-4" />
          {t('Dictation · speech to text (STT)')}
        </h3>
        <p className="text-[13px] leading-[1.45] text-secondary">
          {t(
            'In any conversation, use the microphone and speak instead of typing. Review the text in the message box before sending.',
          )}
        </p>
        {content}
      </section>
    )

  return (
    <SettingsCard
      title={t('Dictation (microphone)')}
      description={t(
        'Use the microphone in a chat to turn your speech into text before you send it.',
      )}
    >
      {content}
    </SettingsCard>
  )
}
import { Mic } from 'lucide-react'
