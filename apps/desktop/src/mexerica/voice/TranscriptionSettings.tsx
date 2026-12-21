import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'

import { voiceKeyStatusText } from './providers'
import { SettingsCard } from './SettingsCard'
import { TranscriptionChoice } from './TranscriptionChoice'
import { retentionText, TRANSCRIPTION_NAMES } from './transcription-names'
import {
  quotaExceededText,
  translationExceededText,
  translationUsageText,
  usageText,
} from './transcription-text'
import {
  TRANSCRIPTION_KEY_VAULT,
  useTranscriptionCapabilities,
  useTranscriptionKeysQuery,
  useTranscriptionUsage,
  useVoiceKeyChange,
} from './use-voice'
import { VoiceKeyRow } from './VoiceKeys'

import type { SavedKey } from './saved-keys'
import type {
  TranscriptionCapabilities,
  TranscriptionProvider,
  TranscriptionUsage,
} from './transcription'
import type { ReactNode } from 'react'

/**
 * Shown only where the server offers transcription, with the person's own key or managed minutes.
 * As a block of the Voice screen it always shows, and the own key sits in the connected accounts.
 */
export function TranscriptionSettings({
  userId,
  block = false,
  scoped = false,
  permissions,
}: {
  userId: string
  block?: boolean
  scoped?: boolean
  permissions?: ReactNode
}) {
  const offer = useTranscriptionCapabilities(userId)
  const keys = useTranscriptionKeysQuery(userId, true)
  const managed = Boolean(offer?.managed)
  const fetched = useTranscriptionUsage(userId, managed)
  const usage = managed ? fetched : undefined
  const removable = offer?.personalKey ? [] : (keys.data ?? [])
  const mamute = keys.data?.find((key) => key.provider === 'mamute')
  const saved = removable.length > 0 && <SavedTranscriptionKeys userId={userId} saved={removable} />
  const usageLines = usage && offer && <UsageLines usage={usage} offer={offer} />

  if (scoped)
    return (
      <div className="space-y-4">
        {offer?.choice ? (
          <TranscriptionChoice
            userId={userId}
            choice={offer.choice}
            keys={keys.data}
            scoped
            permissions={permissions}
          />
        ) : (
          <>
            <p role="status" className="text-[13px] text-secondary">
              {offer
                ? retentionText('mamute')
                : t('Transcribing audio and video is not available on this server.')}
            </p>
            {permissions}
          </>
        )}
        {offer && (
          <aside className="rounded-xl bg-surface-muted px-4 py-3 text-[13px]">
            <h3 className="font-semibold text-primary">{t('How to use')}</h3>
            <p className="mt-1 text-secondary">
              {t(
                'Open a conversation with a Bot and ask: “Transcribe the recordings I sent.” Nothing is processed here.',
              )}
            </p>
          </aside>
        )}
        {usageLines && <div className="text-[12px]">{usageLines}</div>}
      </div>
    )

  if (block)
    return (
      <SettingsCard
        title={t('Transcribe audio and video')}
        description={t(
          'Choose where Bots turn audio or video into text. Set up translation in the Bot’s tools when available. Nothing is processed here.',
        )}
      >
        <div className="space-y-2 px-4 py-3 text-[12px]">
          {!offer && (
            <p role="status" className="text-tertiary">
              {t('Transcribing audio and video is not available on this server.')}
            </p>
          )}
          {offer && !offer.choice && <p className="text-tertiary">{retentionText('mamute')}</p>}
          {usageLines}
        </div>
        {offer?.choice && (
          <TranscriptionChoice userId={userId} choice={offer.choice} keys={keys.data} />
        )}
      </SettingsCard>
    )
  if (!offer) return saved || null

  return (
    <div className="mt-8 space-y-4">
      <SubHeader title={t('Audio and video transcription')} />
      <p className="text-[12px] text-tertiary">
        {t('Your Bots can turn the audio and video messages they receive into text.')}
      </p>
      {usageLines && <div className="space-y-4 text-[12px]">{usageLines}</div>}
      {saved}
      {offer.personalKey && (
        <div className="space-y-2">
          <p className="text-[12px] text-tertiary">{retentionText('mamute')}</p>
          {keys.isError && (
            <div className="flex items-center gap-3">
              <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
              <Button size="xs" variant="secondary" onClick={() => void keys.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {keys.data === undefined && !keys.isError && (
            <p className="text-[12px] text-tertiary">{t('Loading your saved keys…')}</p>
          )}
          {keys.data !== undefined && (
            <VoiceKeyRow
              userId={userId}
              provider="mamute"
              vault={TRANSCRIPTION_KEY_VAULT}
              name="Mamute"
              saved={mamute}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** This month's minutes and any limit reached, for transcription and for translation. */
function UsageLines({
  usage,
  offer,
}: {
  usage: TranscriptionUsage
  offer: TranscriptionCapabilities
}) {
  const exceeded = quotaExceededText(usage, offer)
  const translation = usage.translation
  const translationExceeded = translation ? translationExceededText(translation) : null

  return (
    <>
      <p className="text-secondary" role="status">
        {usageText(usage)}
      </p>
      {exceeded && <p className="text-warning">{exceeded}</p>}
      {translation && <p className="text-secondary">{translationUsageText(translation)}</p>}
      {translationExceeded && <p className="text-warning">{translationExceeded}</p>}
    </>
  )
}

/** Keys saved while the own key was offered, shown where it no longer is: they can only be removed. */
export function SavedTranscriptionKeys({
  userId,
  saved,
  hideKeySuffix = false,
}: {
  userId: string
  saved: SavedKey<TranscriptionProvider>[]
  hideKeySuffix?: boolean
}) {
  const change = useVoiceKeyChange(userId, TRANSCRIPTION_KEY_VAULT)

  return (
    <div className="mt-8 space-y-2">
      <SubHeader title={t('Audio and video transcription')} />
      <p className="text-[12px] text-tertiary">
        {t('Your own transcription key is off right now. You can still remove the key you saved.')}
      </p>
      {saved.map((key) => (
        <div
          key={key.provider}
          className="flex items-center justify-between gap-3 rounded-lg border border-main p-3"
        >
          <div>
            <div className="text-[13px] font-medium text-main">
              {TRANSCRIPTION_NAMES[key.provider]}
            </div>
            <div className="text-[12px] text-tertiary">
              {voiceKeyStatusText(key.status, key.last4, hideKeySuffix)}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={Boolean(change.pending)}
            onClick={() => {
              if (!change.isBusy()) change.mutate({ kind: 'remove', provider: key.provider })
            }}
          >
            {t('Remove')}
          </Button>
        </div>
      ))}
    </div>
  )
}
