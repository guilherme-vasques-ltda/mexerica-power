import { locale, t } from '../../../i18n/index.ts'

/** Both the Inbox and the run show when this approval began, in the reader's time zone. */
export function approvalWaitLabel(iso: string, now = new Date()): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''
  const today = date.toDateString() === now.toDateString()
  const at = new Intl.DateTimeFormat(locale, {
    ...(today ? {} : { dateStyle: 'medium' }),
    timeStyle: 'short',
  }).format(date)

  return t('Waiting for approval since {time}', { time: at })
}
