import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'

import { TRANSCRIPTION_PROVIDERS } from './transcription'
import { quotaExceededText, usageText } from './transcription-text'
import {
  TRANSCRIPTION_KEY_VAULT,
  useTranscriptionCapabilities,
  useTranscriptionKeysQuery,
  useTranscriptionUsage,
} from './use-voice'
import { VoiceKeyRow } from './VoiceKeys'

const [PROVIDER] = TRANSCRIPTION_PROVIDERS

/** Shown only where the server offers transcription, with the person's own key or managed minutes. */
export function TranscriptionSettings({ userId }: { userId: string }) {
  const offer = useTranscriptionCapabilities(userId)
  const keys = useTranscriptionKeysQuery(userId, Boolean(offer?.personalKey))
  const managed = Boolean(offer?.managed)
  const fetched = useTranscriptionUsage(userId, managed)
  const usage = managed ? fetched : undefined

  if (!offer) return null
  const exceeded = usage ? quotaExceededText(usage, offer.overage) : null

  return (
    <div className="mt-8 space-y-4">
      <SubHeader title={t('Audio and video transcription')} />
      <p className="text-[12px] text-tertiary">
        {t('Your Bots can turn the audio and video messages they receive into text.')}
      </p>
      {usage && (
        <p className="text-[12px] text-secondary" role="status">
          {usageText(usage)}
        </p>
      )}
      {exceeded && <p className="text-[12px] text-warning">{exceeded}</p>}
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
