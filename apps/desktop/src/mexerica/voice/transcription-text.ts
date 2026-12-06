import { t } from '../../i18n/index.ts'

import type { TranscriptionUsage } from './transcription.ts'

/** "1 h 20 min", "2 h" or "45 min". */
export function durationText(total: number): string {
  const hours = Math.floor(total / 60)
  const rest = total % 60

  if (hours && rest) return t('{h} h {m} min', { h: hours, m: rest })
  if (hours) return t('{hours} h', { hours })

  return t('{n} min', { n: rest })
}

export function usageText(usage: TranscriptionUsage): string {
  return t('{used} of {limit} used this month', {
    used: durationText(usage.usedMinutes + usage.reservedMinutes),
    limit: durationText(usage.limitMinutes),
  })
}

/** Shown only when the server says the free minutes ran out; buying more only where offered. */
export function quotaExceededText(usage: TranscriptionUsage, overage: boolean): string | null {
  if (!usage.exceeded) return null
  const limit = durationText(usage.limitMinutes)

  return overage
    ? t('You used the {limit} of free transcription this month. Use your own key or buy more.', {
        limit,
      })
    : t('You used the {limit} of free transcription this month. Use your own key.', { limit })
}

/** The words for each transcription error code; the server sends only the code. */
export function transcriptionErrorText(code: string | undefined): string | undefined {
  const text: Record<string, string> = {
    transcription_key_invalid: t('The provider did not accept this key.'),
    transcription_key_malformed: t('This does not look like an API key.'),
    transcription_key_missing: t('No key saved yet.'),
    transcription_key_changed: t('The key changed while it was being saved. Try again.'),
    transcription_key_checks_limited: t('Too many key checks. Try again later.'),
    transcription_provider_limited: t(
      'The provider is limiting requests. Wait a few minutes and try again.',
    ),
    transcription_provider_unreachable: t('Could not reach the transcription provider. Try again.'),
    transcription_quota_exceeded: t('The free transcription minutes for this month are used up.'),
  }

  return code === undefined ? undefined : text[code]
}
