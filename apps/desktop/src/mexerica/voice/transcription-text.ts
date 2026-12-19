import { locale, t } from '../../i18n/index.ts'

import type { TranscriptionUsage, TranslationUsage } from './transcription.ts'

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

/** "Translation: 1,200 of 50,000 characters", in the app's language. */
export function translationUsageText(usage: TranslationUsage, language: string = locale): string {
  const number = new Intl.NumberFormat(language)

  return t('Translation: {used} of {limit} characters', {
    used: number.format(usage.usedChars + usage.reservedChars),
    limit: number.format(usage.limitChars),
  })
}

/** Shown only when the server says the translation characters ran out; nothing is offered to buy. */
export function translationExceededText(usage: TranslationUsage): string | null {
  return usage.exceeded ? t("You used this month's translation characters.") : null
}

/** Shown only when the server says the free minutes ran out; it suggests only what the server offers. */
export function quotaExceededText(
  usage: TranscriptionUsage,
  offer: { personalKey: boolean; overage: boolean },
): string | null {
  if (!usage.exceeded) return null
  const limit = durationText(usage.limitMinutes)

  if (offer.personalKey && offer.overage)
    return t(
      'You used the {limit} of free transcription this month. Use your own key or buy more.',
      {
        limit,
      },
    )
  if (offer.personalKey)
    return t('You used the {limit} of free transcription this month. Use your own key.', { limit })
  if (offer.overage)
    return t('You used the {limit} of free transcription this month. Buy more to keep going.', {
      limit,
    })

  return t('You used the {limit} of free transcription this month.', { limit })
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
    transcription_no_balance: t('The provider account has no credit left.'),
    transcription_provider_unavailable: t('This provider is not offered on this server.'),
  }

  return code === undefined ? undefined : text[code]
}
