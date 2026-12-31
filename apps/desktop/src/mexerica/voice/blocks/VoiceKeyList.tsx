import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { voiceKeyPageLabel } from '../key-test'
import { VOICE_PROVIDER_INFO } from '../providers'
import { retentionText, TRANSCRIPTION_KEY_PAGES, TRANSCRIPTION_NAMES } from '../transcription-names'
import { TRANSCRIPTION_KEY_VAULT, VOICE_KEY_VAULT } from '../use-voice'
import { VoiceKeyRow } from '../VoiceKeys'

import { AccountRow } from './AccountRow'
import { keyUses } from './voice-blocks'

import type { VoiceCapabilities } from '../contract'
import type { useVoiceAccounts } from './use-voice-accounts'

function KeyListStatus({
  error,
  loading,
  retry,
}: {
  error: boolean
  loading: boolean
  retry: () => void
}) {
  if (error)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
        <Button size="xs" variant="secondary" onClick={retry}>
          {t('Try again')}
        </Button>
      </div>
    )

  return loading ? (
    <p role="status" className="text-[12px] text-secondary">
      {t('Loading your saved keys…')}
    </p>
  ) : null
}

/** One line per service; opening it shows its key field. */
export function VoiceKeyList({
  userId,
  voice,
  accounts,
  onlyElevenLabs = false,
  selected,
  onToggle,
  onSaved,
}: {
  userId: string
  voice: VoiceCapabilities
  accounts: ReturnType<typeof useVoiceAccounts>
  onlyElevenLabs?: boolean
  selected: string | undefined
  onToggle: (provider: string) => void
  onSaved?: () => void
}) {
  const {
    testFeedback,
    voiceProviders,
    query,
    transcriptionKeys,
    transcriptionProviders,
    deepgramDictates,
    deepgramTranscribes,
  } = accounts

  return (
    <>
      {voiceProviders.length > 0 && (
        <KeyListStatus
          error={query.isError}
          loading={query.data === undefined}
          retry={() => void query.refetch()}
        />
      )}
      {!onlyElevenLabs && transcriptionProviders.length > 0 && (
        <KeyListStatus
          error={transcriptionKeys.isError}
          loading={transcriptionKeys.data === undefined}
          retry={() => void transcriptionKeys.refetch()}
        />
      )}
      <ul className="space-y-1">
        {query.data !== undefined &&
          (onlyElevenLabs ? voiceProviders.filter((p) => p === 'elevenlabs') : voiceProviders).map(
            (provider) => {
              const { name, keysUrl } = VOICE_PROVIDER_INFO[provider]
              const saved = query.data.find((key) => key.provider === provider)

              return (
                <AccountRow
                  key={provider}
                  provider={provider}
                  name={name}
                  uses={keyUses(voice, provider)}
                  status={saved?.status}
                  open={selected === provider}
                  onToggle={() => onToggle(provider)}
                >
                  <VoiceKeyRow
                    bare
                    hideKeySuffix
                    userId={userId}
                    provider={provider}
                    vault={VOICE_KEY_VAULT}
                    name={name}
                    link={{ href: keysUrl, label: voiceKeyPageLabel(provider) }}
                    saved={saved}
                    testFeedback={testFeedback(provider)}
                    onSaved={onSaved}
                  />
                </AccountRow>
              )
            },
          )}
        {!onlyElevenLabs &&
          transcriptionKeys.data !== undefined &&
          transcriptionProviders.map((provider) => {
            const name = TRANSCRIPTION_NAMES[provider]
            const saved = transcriptionKeys.data.find((key) => key.provider === provider)
            const page = TRANSCRIPTION_KEY_PAGES[provider]
            const uses = [
              ...(provider === 'deepgram' && deepgramDictates ? [t('Dictation')] : []),
              ...(provider === 'deepgram' &&
              voice.modelCatalog?.tts.some((entry) => entry.provider === provider)
                ? [t('Read aloud')]
                : []),
              ...(provider === 'mamute' || deepgramTranscribes
                ? [t('Transcribe audio and video')]
                : []),
            ]

            return (
              <AccountRow
                key={provider}
                provider={provider}
                name={name}
                uses={uses}
                status={saved?.status}
                open={selected === provider}
                onToggle={() => onToggle(provider)}
              >
                <p className="text-[12px] text-secondary">{retentionText(provider)}</p>
                <VoiceKeyRow
                  bare
                  hideKeySuffix
                  userId={userId}
                  provider={provider}
                  vault={TRANSCRIPTION_KEY_VAULT}
                  name={name}
                  link={page ? { href: page, label: t('Get a Deepgram key') } : undefined}
                  saved={saved}
                  testFeedback={testFeedback(provider)}
                />
              </AccountRow>
            )
          })}
      </ul>
    </>
  )
}
