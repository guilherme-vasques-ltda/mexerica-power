import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { ProviderMark } from '../../connect-ai/logos/ProviderLogo'
import { availableVoiceKeyProviders } from '../contract'
import { voiceKeyPageLabel } from '../key-test'
import { VOICE_PROVIDER_INFO } from '../providers'
import { retentionText, TRANSCRIPTION_KEY_PAGES, TRANSCRIPTION_NAMES } from '../transcription-names'
import { SavedTranscriptionKeys } from '../TranscriptionSettings'
import {
  TRANSCRIPTION_KEY_VAULT,
  useTranscriptionCapabilities,
  useTranscriptionKeysQuery,
  useVoiceKeysQuery,
  VOICE_KEY_VAULT,
} from '../use-voice'
import { VoiceKeyRow } from '../VoiceKeys'

import { AccountRow } from './AccountRow'
import { keyUses } from './voice-blocks'

import type { VoiceCapabilities } from '../contract'
import type { VoiceKeyTestResult } from '../key-test'
import type { TranscriptionProvider } from '../transcription'
import type { Dispatch, ReactNode, SetStateAction } from 'react'

export type ConnectionDialog = { open: boolean; selected?: string; fromAudioTools?: true }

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

function useTestFeedback() {
  const [results, setResults] = useState<Partial<Record<string, VoiceKeyTestResult | null>>>({})

  return (provider: string) => ({
    result: results[provider] ?? null,
    setResult: (result: VoiceKeyTestResult | null) =>
      setResults((current) => ({ ...current, [provider]: result })),
  })
}

export function ConnectedAccounts({
  userId,
  voice,
  removable,
  showMarks = false,
  connection,
  setConnection,
}: {
  userId: string
  voice: VoiceCapabilities
  removable: ReactNode
  showMarks?: boolean
  connection: ConnectionDialog
  setConnection: Dispatch<SetStateAction<ConnectionDialog>>
}) {
  const voiceProviders = availableVoiceKeyProviders(voice)
  const query = useVoiceKeysQuery(userId, voiceProviders.length > 0)
  const transcription = useTranscriptionCapabilities(userId)
  const transcriptionKeys = useTranscriptionKeysQuery(userId, true)
  const fromAudioTools = connection.fromAudioTools === true
  const open = connection.open && (!fromAudioTools || voiceProviders.includes('elevenlabs'))
  const selected = connection.selected
  const testFeedback = useTestFeedback()
  const deepgramKey = transcriptionKeys.data?.find((key) => key.provider === 'deepgram')
  const deepgramDictates = Boolean(
    voice.dictation?.providers.includes('deepgram') ||
    voice.modelCatalog?.stt.some((entry) => entry.provider === 'deepgram'),
  )
  const deepgramTranscribes = Boolean(transcription?.choice?.providers.includes('deepgram'))
  const mamute = Boolean(transcription?.personalKey)
  const deepgram = deepgramDictates || deepgramTranscribes || (mamute && Boolean(deepgramKey))
  const transcriptionProviders: TranscriptionProvider[] = []

  if (mamute) transcriptionProviders.push('mamute')
  if (deepgram || voice.modelCatalog?.tts.some((entry) => entry.provider === 'deepgram'))
    transcriptionProviders.push('deepgram')

  const retiredTranscriptionKeys =
    transcriptionKeys.data?.filter((key) => !transcriptionProviders.includes(key.provider)) ?? []
  const toggle = (provider: string) =>
    setConnection((current) => ({
      ...current,
      selected: current.selected === provider ? undefined : provider,
    }))
  const connected = [
    ...voiceProviders
      .filter((provider) =>
        query.data?.some((key) => key.provider === provider && key.status === 'ok'),
      )
      .map((provider) => ({ provider, name: VOICE_PROVIDER_INFO[provider].name })),
    ...transcriptionProviders
      .filter((provider) =>
        transcriptionKeys.data?.some((key) => key.provider === provider && key.status === 'ok'),
      )
      .map((provider) => ({ provider, name: TRANSCRIPTION_NAMES[provider] })),
  ]

  if (
    !voiceProviders.length &&
    !transcriptionProviders.length &&
    !retiredTranscriptionKeys.length &&
    !removable
  )
    return null

  return (
    <>
      <div className="flex items-center gap-3">
        {showMarks && connected.length > 0 && (
          <ul
            aria-label={t('Connected services')}
            className="hidden items-center -space-x-1 md:flex rtl:space-x-reverse"
          >
            {connected.map(({ provider, name }) => {
              const mark = providerMarkFor(provider)

              return (
                <li
                  key={provider}
                  title={name}
                  aria-label={name}
                  className="grid size-[26px] place-items-center rounded-full border border-line-control bg-surface-muted text-[12px] font-semibold text-primary"
                >
                  {mark ? (
                    <ProviderMark id={mark} className="size-4" />
                  ) : (
                    <span aria-hidden>{name.charAt(0)}</span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <Button onClick={() => setConnection({ open: true })} aria-haspopup="dialog">
          <Plus aria-hidden className="size-3.5" />
          {t('Add connection')}
        </Button>
      </div>
      <Modal
        open={open}
        onClose={() => setConnection((current) => ({ ...current, open: false }))}
        title={
          fromAudioTools
            ? t('Connect {name}', { name: VOICE_PROVIDER_INFO.elevenlabs.name })
            : t('Add connection')
        }
        description={t(
          'One key per provider serves everything that provider does. It is stored encrypted and never shown again.',
        )}
        width={560}
      >
        <div className="space-y-3 px-5 pb-5">
          {voiceProviders.length > 0 && (
            <KeyListStatus
              error={query.isError}
              loading={query.data === undefined}
              retry={() => void query.refetch()}
            />
          )}
          {!fromAudioTools && (mamute || deepgram) && (
            <KeyListStatus
              error={transcriptionKeys.isError}
              loading={transcriptionKeys.data === undefined}
              retry={() => void transcriptionKeys.refetch()}
            />
          )}
          <ul className="space-y-1">
            {query.data !== undefined &&
              (fromAudioTools
                ? voiceProviders.filter((p) => p === 'elevenlabs')
                : voiceProviders
              ).map((provider) => {
                const { name, keysUrl } = VOICE_PROVIDER_INFO[provider]
                const saved = query.data.find((key) => key.provider === provider)

                return (
                  <AccountRow
                    key={provider}
                    provider={provider}
                    name={name}
                    uses={keyUses(voice, provider)}
                    status={saved?.status}
                    open={open && selected === provider}
                    onToggle={() => toggle(provider)}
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
                      onSaved={
                        fromAudioTools
                          ? () =>
                              setConnection((current) =>
                                current === connection ? { ...current, open: false } : current,
                              )
                          : undefined
                      }
                    />
                  </AccountRow>
                )
              })}
            {!fromAudioTools &&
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
                    open={open && selected === provider}
                    onToggle={() => toggle(provider)}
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
          {!fromAudioTools && removable}
          {!fromAudioTools && retiredTranscriptionKeys.length > 0 && (
            <SavedTranscriptionKeys
              userId={userId}
              saved={retiredTranscriptionKeys}
              hideKeySuffix
            />
          )}
        </div>
      </Modal>
    </>
  )
}
