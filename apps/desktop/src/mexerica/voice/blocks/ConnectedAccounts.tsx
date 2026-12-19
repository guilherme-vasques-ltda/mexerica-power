import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { voiceKeyPageLabel } from '../key-test'
import { VOICE_PROVIDER_INFO } from '../providers'
import { SettingsCard } from '../SettingsCard'
import { TRANSCRIPTION_KEY_PAGES } from '../transcription-names'
import {
  TRANSCRIPTION_KEY_VAULT,
  useTranscriptionCapabilities,
  useTranscriptionKeysQuery,
  useVoiceKeysQuery,
  VOICE_KEY_VAULT,
} from '../use-voice'
import { VoiceKeyRow } from '../VoiceKeys'

import { keyUses } from './voice-blocks'

import type { VoiceCapabilities } from '../contract'
import type { ReactNode } from 'react'

function AccountRow({
  name,
  uses,
  children,
}: {
  name: string
  uses: string[]
  children: ReactNode
}) {
  return (
    <div className="space-y-2 px-4 py-3">
      <div>
        <div className="text-[13px] font-medium text-main">{name}</div>
        <div className="text-[12px] text-tertiary">
          {uses.length
            ? t('Used for: {uses}', { uses: uses.join(', ') })
            : t('Nothing on this server uses it yet.')}
        </div>
      </div>
      {children}
    </div>
  )
}

/** One key per provider, saved once and used by every block that provider serves. */
export function ConnectedAccounts({ userId, voice }: { userId: string; voice: VoiceCapabilities }) {
  const query = useVoiceKeysQuery(userId, voice.keys.length > 0)
  const transcription = useTranscriptionCapabilities(userId)
  const transcriptionKeys = useTranscriptionKeysQuery(userId, Boolean(transcription?.personalKey))
  const deepgramKey = transcriptionKeys.data?.find((key) => key.provider === 'deepgram')
  // Offered, or saved before the server stopped offering it, so it can still be removed.
  const deepgramDictates = Boolean(voice.dictation?.providers.includes('deepgram'))
  const deepgram = Boolean(
    transcription?.choice?.providers.includes('deepgram') || deepgramDictates || deepgramKey,
  )

  if (!voice.keys.length && !transcription?.personalKey) return null

  return (
    <SettingsCard
      title={t('Connected accounts')}
      description={t(
        'One key per provider serves everything that provider does. It is stored encrypted and never shown again.',
      )}
    >
      {query.isError && (
        <div className="flex items-center gap-3 px-4 py-3">
          <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
          <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {voice.keys.length > 0 && query.data === undefined && !query.isError && (
        <p className="px-4 py-3 text-[12px] text-tertiary">{t('Loading your saved keys…')}</p>
      )}
      {query.data !== undefined &&
        voice.keys.map((provider) => (
          <AccountRow
            key={provider}
            name={VOICE_PROVIDER_INFO[provider].name}
            uses={keyUses(voice, provider)}
          >
            <VoiceKeyRow
              bare
              userId={userId}
              provider={provider}
              vault={VOICE_KEY_VAULT}
              name={VOICE_PROVIDER_INFO[provider].name}
              link={{
                href: VOICE_PROVIDER_INFO[provider].keysUrl,
                label: voiceKeyPageLabel(provider),
              }}
              saved={query.data.find((key) => key.provider === provider)}
            />
          </AccountRow>
        ))}
      {transcription?.personalKey && transcriptionKeys.data !== undefined && (
        <AccountRow name="Mamute" uses={[t('Transcribe audio and video')]}>
          <VoiceKeyRow
            bare
            userId={userId}
            provider="mamute"
            vault={TRANSCRIPTION_KEY_VAULT}
            name="Mamute"
            saved={transcriptionKeys.data.find((key) => key.provider === 'mamute')}
          />
        </AccountRow>
      )}
      {deepgram && transcriptionKeys.data !== undefined && (
        <AccountRow
          name="Deepgram"
          uses={[
            ...(deepgramDictates ? [t('Dictation')] : []),
            ...(transcription?.choice?.providers.includes('deepgram')
              ? [t('Transcribe audio and video')]
              : []),
          ]}
        >
          <VoiceKeyRow
            bare
            userId={userId}
            provider="deepgram"
            vault={TRANSCRIPTION_KEY_VAULT}
            name="Deepgram"
            link={{ href: TRANSCRIPTION_KEY_PAGES.deepgram!, label: t('Get a Deepgram key') }}
            saved={deepgramKey}
          />
        </AccountRow>
      )}
    </SettingsCard>
  )
}
