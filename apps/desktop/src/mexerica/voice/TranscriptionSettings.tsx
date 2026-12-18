import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'

import { voiceKeyStatusText } from './providers'
import { SettingsCard } from './SettingsCard'
import { TRANSCRIPTION_PROVIDERS } from './transcription'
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

const [PROVIDER] = TRANSCRIPTION_PROVIDERS

/**
 * Shown only where the server offers transcription, with the person's own key or managed minutes.
 * As a block of the Voice screen it always shows, and the own key sits in the connected accounts.
 */
export function TranscriptionSettings({
  userId,
  block = false,
}: {
  userId: string
  block?: boolean
}) {
  const offer = useTranscriptionCapabilities(userId)
  const keys = useTranscriptionKeysQuery(userId, true)
  const managed = Boolean(offer?.managed)
  const fetched = useTranscriptionUsage(userId, managed)
  const usage = managed ? fetched : undefined
  const removable = offer?.personalKey ? undefined : keys.data?.at(0)
  const saved = removable && <SavedTranscriptionKey userId={userId} saved={removable} />
  const usageLines = usage && offer && <UsageLines usage={usage} offer={offer} />

  if (block)
    return (
      <>
        <SettingsCard
          title={t('Transcribe audio and video')}
          description={t('Your Bots can turn the audio and video messages they receive into text.')}
        >
          <div className="space-y-2 px-4 py-3 text-[12px]">
            {!offer && (
              <p role="status" className="text-tertiary">
                {t('Transcribing audio and video is not available on this server.')}
              </p>
            )}
            {offer && (
              <p className="text-tertiary">
                {t(
                  'Mamute keeps the audio and the text for 7 days and then deletes them on its own; they cannot be deleted sooner.',
                )}
              </p>
            )}
            {usageLines}
          </div>
        </SettingsCard>
        {saved}
      </>
    )
  if (!offer) return saved || null

  return (
    <div className="mt-8 space-y-4">
      <SubHeader title={t('Audio and video transcription')} />
      <p className="text-[12px] text-tertiary">
        {t('Your Bots can turn the audio and video messages they receive into text.')}
      </p>
      {usageLines && <div className="space-y-4 text-[12px]">{usageLines}</div>}
      {removable && <SavedTranscriptionKey userId={userId} saved={removable} />}
      {offer.personalKey && (
        <div className="space-y-2">
          <p className="text-[12px] text-tertiary">
            {t(
              'Mamute keeps the audio and the text for 7 days and then deletes them on its own; they cannot be deleted sooner.',
            )}
          </p>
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
              provider={PROVIDER}
              vault={TRANSCRIPTION_KEY_VAULT}
              name="Mamute"
              saved={keys.data.at(0)}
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

/** A key saved while the own key was offered, shown where it no longer is: it can only be removed. */
function SavedTranscriptionKey({
  userId,
  saved,
}: {
  userId: string
  saved: SavedKey<TranscriptionProvider>
}) {
  const change = useVoiceKeyChange(userId, TRANSCRIPTION_KEY_VAULT)

  return (
    <div className="mt-8 space-y-2">
      <SubHeader title={t('Audio and video transcription')} />
      <p className="text-[12px] text-tertiary">
        {t('Your own transcription key is off right now. You can still remove the key you saved.')}
      </p>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-main p-3">
        <div>
          <div className="text-[13px] font-medium text-main">Mamute</div>
          <div className="text-[12px] text-tertiary">
            {voiceKeyStatusText(saved.status, saved.last4)}
          </div>
        </div>
        <Button
          size="xs"
          variant="ghost"
          disabled={change.isPending}
          onClick={() => change.mutate({ kind: 'remove', provider: saved.provider })}
        >
          {t('Remove')}
        </Button>
      </div>
    </div>
  )
}
