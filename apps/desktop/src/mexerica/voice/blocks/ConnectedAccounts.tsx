import clsx from 'clsx'
import { ChevronDown, Plus } from 'lucide-react'
import { useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { ProviderLogo, ProviderMark } from '../../connect-ai/logos/ProviderLogo'
import { voiceKeyPageLabel } from '../key-test'
import { VOICE_PROVIDER_INFO, voiceKeyStatusText } from '../providers'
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

import { keyUses } from './voice-blocks'

import type { VoiceCapabilities } from '../contract'
import type { VoiceKeyTestResult } from '../key-test'
import type { SavedKey } from '../saved-keys'
import type { TranscriptionProvider } from '../transcription'
import type { ReactNode } from 'react'

function AccountRow({
  provider,
  name,
  uses,
  status,
  open,
  onToggle,
  children,
}: {
  provider: string
  name: string
  uses: string[]
  status: SavedKey<string>['status'] | undefined
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const id = useId()
  const logo = providerMarkFor(provider)

  return (
    <li>
      <Button
        variant="ghost"
        className="h-auto w-full justify-between whitespace-normal rounded-lg px-3 py-2 text-start"
        aria-expanded={open}
        aria-controls={id}
        aria-labelledby={`${id}-name`}
        aria-describedby={open ? `${id}-uses` : `${id}-uses ${id}-status`}
        onClick={onToggle}
      >
        <span className="flex min-w-0 items-center gap-3">
          {logo ? (
            <ProviderLogo id={logo} />
          ) : (
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-[14px] font-semibold text-primary"
            >
              {name.slice(0, 1)}
            </span>
          )}
          <span className="min-w-0">
            <span id={`${id}-name`} className="block text-[14px] text-primary">
              {name}
            </span>
            <span id={`${id}-uses`} className="block text-[12px] font-normal text-secondary">
              {uses.length
                ? t('Used for: {uses}', { uses: uses.join(', ') })
                : t('Nothing on this server uses it yet.')}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!open && (
            <span
              id={`${id}-status`}
              className={clsx(
                'text-[12px]',
                status === 'ok' && 'text-success',
                status === 'invalid' && 'text-warning',
              )}
            >
              {voiceKeyStatusText(status, undefined, true)}
            </span>
          )}
          <ChevronDown aria-hidden className={clsx('size-4', open && 'rotate-180')} />
        </span>
      </Button>
      <div id={id} hidden={!open}>
        {open && <div className="space-y-2 px-3 pb-3 pt-1">{children}</div>}
      </div>
    </li>
  )
}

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
}: {
  userId: string
  voice: VoiceCapabilities
  removable: ReactNode
  showMarks?: boolean
}) {
  const query = useVoiceKeysQuery(userId, voice.keys.length > 0)
  const transcription = useTranscriptionCapabilities(userId)
  const transcriptionKeys = useTranscriptionKeysQuery(userId, true)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string>()
  const testFeedback = useTestFeedback()
  const deepgramKey = transcriptionKeys.data?.find((key) => key.provider === 'deepgram')
  const deepgramDictates = Boolean(voice.dictation?.providers.includes('deepgram'))
  const deepgramTranscribes = Boolean(transcription?.choice?.providers.includes('deepgram'))
  const mamute = Boolean(transcription?.personalKey)
  const deepgram = deepgramDictates || deepgramTranscribes || (mamute && Boolean(deepgramKey))
  const transcriptionProviders: TranscriptionProvider[] = []

  if (mamute) transcriptionProviders.push('mamute')
  if (deepgram) transcriptionProviders.push('deepgram')

  const retiredTranscriptionKeys =
    transcriptionKeys.data?.filter((key) => !transcriptionProviders.includes(key.provider)) ?? []
  const toggle = (provider: string) =>
    setSelected((current) => (current === provider ? undefined : provider))
  const connected = [
    ...voice.keys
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
    !voice.keys.length &&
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
        <Button
          onClick={() => {
            setSelected(undefined)
            setOpen(true)
          }}
          aria-haspopup="dialog"
        >
          <Plus aria-hidden className="size-3.5" />
          {t('Add connection')}
        </Button>
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('Add connection')}
        description={t(
          'One key per provider serves everything that provider does. It is stored encrypted and never shown again.',
        )}
        width={560}
      >
        <div className="space-y-3 px-5 pb-5">
          {voice.keys.length > 0 && (
            <KeyListStatus
              error={query.isError}
              loading={query.data === undefined}
              retry={() => void query.refetch()}
            />
          )}
          {(mamute || deepgram) && (
            <KeyListStatus
              error={transcriptionKeys.isError}
              loading={transcriptionKeys.data === undefined}
              retry={() => void transcriptionKeys.refetch()}
            />
          )}
          <ul className="space-y-1">
            {query.data !== undefined &&
              voice.keys.map((provider) => {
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
                    />
                  </AccountRow>
                )
              })}
            {transcriptionKeys.data !== undefined &&
              transcriptionProviders.map((provider) => {
                const name = TRANSCRIPTION_NAMES[provider]
                const saved = transcriptionKeys.data.find((key) => key.provider === provider)
                const page = TRANSCRIPTION_KEY_PAGES[provider]
                const uses = [
                  ...(provider === 'deepgram' && deepgramDictates ? [t('Dictation')] : []),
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
          {removable}
          {retiredTranscriptionKeys.length > 0 && (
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
