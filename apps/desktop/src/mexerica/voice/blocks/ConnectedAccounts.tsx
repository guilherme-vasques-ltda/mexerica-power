import { Plus } from 'lucide-react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { ProviderMark } from '../../connect-ai/logos/ProviderLogo'
import { VOICE_PROVIDER_INFO } from '../providers'
import { TRANSCRIPTION_NAMES } from '../transcription-names'
import { SavedTranscriptionKeys } from '../TranscriptionSettings'

import { useVoiceAccounts } from './use-voice-accounts'
import { VoiceKeyList } from './VoiceKeyList'

import type { VoiceCapabilities } from '../contract'
import type { Dispatch, ReactNode, SetStateAction } from 'react'

export type ConnectionDialog = { open: boolean; selected?: string; fromAudioTools?: true }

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
  const accounts = useVoiceAccounts(userId, voice)
  const {
    voiceProviders,
    query,
    transcriptionKeys,
    transcriptionProviders,
    retiredTranscriptionKeys,
  } = accounts
  const fromAudioTools = connection.fromAudioTools === true
  const open = connection.open && (!fromAudioTools || voiceProviders.includes('elevenlabs'))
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
          <VoiceKeyList
            userId={userId}
            voice={voice}
            accounts={accounts}
            onlyElevenLabs={fromAudioTools}
            selected={open ? connection.selected : undefined}
            onToggle={toggle}
            onSaved={
              fromAudioTools
                ? () =>
                    setConnection((current) =>
                      current === connection ? { ...current, open: false } : current,
                    )
                : undefined
            }
          />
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
