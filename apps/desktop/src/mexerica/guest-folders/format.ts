import { locale, t } from '../../i18n/index.ts'
import { encodePastedText } from '../../lib/pastedText.ts'

import { GUEST_LIMIT_MAX } from '../../../shared/mexerica/guest-folders.ts'

import type { GuestMessage } from '../../../shared/mexerica/guest-folders.ts'

export function when(iso: string) {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return iso

  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export const filesLabel = (n: number) => (n === 1 ? t('1 file') : t('{n} files', { n }))

export const hiddenLabel = (n: number) =>
  n === 1 ? t('1 file hidden for safety') : t('{n} files hidden for safety', { n })

export const durationOptions = () => [
  { value: '7', label: t('7 days') },
  { value: '30', label: t('30 days') },
  { value: '90', label: t('90 days') },
]

export type LimitDraft = { daily: string; total: string }

/** The typed numbers, or null while one of them is out of range. */
export function readLimits(draft: LimitDraft) {
  const daily = Number(draft.daily)
  const total = Number(draft.total)
  const fits = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max

  return fits(daily, GUEST_LIMIT_MAX.daily) && fits(total, GUEST_LIMIT_MAX.total)
    ? { daily, total }
    : null
}

/** What goes into the composer. It is never sent on its own: the owner reads it and sends. */
export const preparedMessage = (message: GuestMessage) =>
  `${t('Request from {name}, external guest:', { name: message.guestName })}${encodePastedText(message.text)}`
